#include "engine.hpp"

#include <algorithm>
#include <array>
#include <cstdint>
#include <map>
#include <optional>
#include <set>

namespace checkd {
namespace {

using nlohmann::json;

constexpr std::size_t kMaxChecks = 32;
constexpr std::size_t kMaxRulesPerCheck = 16;

struct Verdict {
  bool pass;
  std::string detail;
};

struct Cidr {
  std::uint32_t network = 0;
  int bits = 0;

  bool Contains(const Cidr& other) const {
    return other.bits >= bits && (other.network & Mask(bits)) == network;
  }
  bool Overlaps(const Cidr& other) const { return Contains(other) || other.Contains(*this); }
  static std::uint32_t Mask(int bits) { return bits == 0 ? 0u : ~std::uint32_t{0} << (32 - bits); }
};

// Strict dotted-quad with a prefix length. Anything else is "not a CIDR".
std::optional<Cidr> ParseCidr(const std::string& text) {
  std::size_t at = 0;
  auto number = [&](int max) -> std::optional<int> {
    int value = 0;
    std::size_t digits = 0;
    while (at < text.size() && text[at] >= '0' && text[at] <= '9' && digits < 3) {
      value = value * 10 + (text[at++] - '0');
      ++digits;
    }
    if (digits == 0 || value > max) return std::nullopt;
    return value;
  };
  std::uint32_t address = 0;
  for (int i = 0; i < 4; ++i) {
    if (i > 0 && (at >= text.size() || text[at++] != '.')) return std::nullopt;
    auto octet = number(255);
    if (!octet) return std::nullopt;
    address = (address << 8) | static_cast<std::uint32_t>(*octet);
  }
  if (at >= text.size() || text[at++] != '/') return std::nullopt;
  auto bits = number(32);
  if (!bits || at != text.size()) return std::nullopt;
  return Cidr{address & Cidr::Mask(*bits), *bits};
}

std::string String(const json& object, const char* key) {
  auto found = object.find(key);
  return found != object.end() && found->is_string() ? found->get<std::string>() : std::string();
}

const json& Member(const json& object, const char* key) {
  static const json kNull;
  if (!object.is_object()) return kNull;
  auto found = object.find(key);
  return found != object.end() ? *found : kNull;
}

// Dot-separated path into an object. Null when any step is missing.
const json& Path(const json& object, const std::string& path) {
  const json* at = &object;
  std::size_t start = 0;
  while (start <= path.size()) {
    std::size_t dot = path.find('.', start);
    if (dot == std::string::npos) dot = path.size();
    at = &Member(*at, path.substr(start, dot - start).c_str());
    start = dot + 1;
  }
  return *at;
}

std::string Show(const json& value) {
  if (value.is_null()) return "nothing";
  if (value.is_string()) return value.get<std::string>();
  return value.dump();
}

std::string TypeWord(const std::string& type) {
  static const std::map<std::string, std::string> kWords = {
      {"aws_vpc", "VPC"},           {"aws_subnet", "subnet"},
      {"aws_security_group", "security group"}, {"aws_instance", "instance"},
      {"aws_s3_bucket", "bucket"}};
  auto found = kWords.find(type);
  return found != kWords.end() ? found->second : type;
}

std::string Plural(std::size_t n, const std::string& word) {
  return std::to_string(n) + " " + word + (n == 1 ? "" : "s");
}

std::vector<const json*> ResourcesOfType(const json& resources, const std::string& type) {
  std::vector<const json*> out;
  for (const auto& r : resources) {
    if (String(r, "type") == type) out.push_back(&r);
  }
  return out;
}

const json* ResourceAt(const json& resources, const std::string& address) {
  for (const auto& r : resources) {
    if (String(r, "address") == address) return &r;
  }
  return nullptr;
}

/* ------------------------------------------------------------ rule fields */

// A rule read from checks.yaml. Every field it uses must be asked for here, so
// that loading a check fails on a missing or misspelt one.
class Rule {
 public:
  Rule(const json& fields, const std::string& check) : fields_(fields), check_(check) {
    if (!fields.is_object()) Fail("a rule must be an object");
    name_ = Text("rule");
  }

  const std::string& name() const { return name_; }

  [[noreturn]] void Fail(const std::string& why) const {
    throw BadRequest("check \"" + check_ + "\": " + why);
  }

  std::string Text(const char* key) {
    used_.insert(key);
    std::string value = String(fields_, key);
    if (value.empty()) Fail(std::string(key) + " is required");
    return value;
  }
  std::string OptionalText(const char* key) {
    used_.insert(key);
    const json& value = Member(fields_, key);
    if (!value.is_null() && !value.is_string()) Fail(std::string(key) + " must be text");
    return String(fields_, key);
  }
  std::optional<int> OptionalInt(const char* key) {
    used_.insert(key);
    const json& value = Member(fields_, key);
    if (value.is_null()) return std::nullopt;
    if (!value.is_number_integer()) Fail(std::string(key) + " must be a whole number");
    return value.get<int>();
  }
  int Port(const char* key) {
    auto port = OptionalInt(key);
    if (!port || *port < 1 || *port > 65535) Fail(std::string(key) + " must be a port number");
    return *port;
  }
  bool Flag(const char* key) {
    used_.insert(key);
    const json& value = Member(fields_, key);
    if (value.is_null()) return false;
    if (!value.is_boolean()) Fail(std::string(key) + " must be true or false");
    return value.get<bool>();
  }
  const json& Value(const char* key) {
    used_.insert(key);
    return Member(fields_, key);
  }

  // Call after reading every field: a field nothing asked for is a mistake.
  void Done() const {
    for (const auto& item : fields_.items()) {
      if (!used_.count(item.key())) Fail("unknown field \"" + item.key() + "\" in rule " + name_);
    }
  }

 private:
  const json& fields_;
  std::string check_;
  std::string name_;
  std::set<std::string> used_;
};

// equals, in, min and max, shared by the property and probe rules.
class Expectation {
 public:
  explicit Expectation(Rule& rule)
      : equals_(rule.Value("equals")), in_(rule.Value("in")), min_(rule.OptionalInt("min")), max_(rule.OptionalInt("max")) {
    if (equals_.is_null() && in_.is_null() && !min_ && !max_) rule.Fail("needs equals, in, min or max");
    if (!in_.is_null() && !in_.is_array()) rule.Fail("in must be a list");
  }

  bool Met(const json& value) const {
    if (!equals_.is_null() && value != equals_) return false;
    if (!in_.is_null() && std::find(in_.begin(), in_.end(), value) == in_.end()) return false;
    if ((min_ || max_) && !value.is_number()) return false;
    if (min_ && value.get<double>() < *min_) return false;
    if (max_ && value.get<double>() > *max_) return false;
    return true;
  }

  std::string Wanted() const {
    if (!equals_.is_null()) return Show(equals_);
    if (!in_.is_null()) return "one of " + in_.dump();
    std::string out;
    if (min_) out = "at least " + std::to_string(*min_);
    if (max_) out += (out.empty() ? "at most " : " and at most ") + std::to_string(*max_);
    return out;
  }

 private:
  json equals_;
  json in_;
  std::optional<int> min_;
  std::optional<int> max_;
};

/* ------------------------------------------------------------------ rules */

Verdict Count(Rule& rule, const Request& request) {
  const std::string type = rule.Text("type");
  const int min = rule.OptionalInt("min").value_or(1);
  const auto max = rule.OptionalInt("max");
  rule.Done();
  const std::size_t n = ResourcesOfType(request.resources, type).size();
  const bool pass = static_cast<int>(n) >= min && (!max || static_cast<int>(n) <= *max);
  std::string detail = Plural(n, TypeWord(type)) + " on the canvas";
  if (!pass) detail += static_cast<int>(n) < min ? ", needs " + std::to_string(min) : ", at most " + std::to_string(*max);
  return {pass, detail};
}

// Counts the `to` nodes with an edge from a `from` node.
Verdict Linked(Rule& rule, const Request& request) {
  const std::string from = rule.Text("from");
  const std::string to = rule.Text("to");
  const bool all = rule.Flag("all");
  const int min = rule.OptionalInt("min").value_or(1);
  const std::string distinct = rule.OptionalText("distinct");
  const int minDistinct = rule.OptionalInt("min_distinct").value_or(0);
  rule.Done();

  std::map<std::string, const json*> nodes;
  for (const auto& node : Member(request.graph, "nodes")) nodes[String(node, "id")] = &node;
  std::set<std::string> linked;
  for (const auto& edge : Member(request.graph, "edges")) {
    auto source = nodes.find(String(edge, "from"));
    auto target = nodes.find(String(edge, "to"));
    if (source == nodes.end() || target == nodes.end()) continue;
    if (String(*source->second, "type") == from && String(*target->second, "type") == to) linked.insert(target->first);
  }

  std::set<std::string> values;
  std::string unlinked;
  for (const auto& [id, node] : nodes) {
    if (String(*node, "type") != to) continue;
    if (!linked.count(id)) {
      if (unlinked.empty()) unlinked = String(*node, "name");
    } else if (!distinct.empty()) {
      values.insert(Show(Member(Member(*node, "props"), distinct.c_str())));
    }
  }

  const std::string summary =
      Plural(linked.size(), TypeWord(to)) + " linked from a " + TypeWord(from);
  if (all && !unlinked.empty()) return {false, unlinked + " is not linked to a " + TypeWord(from)};
  if (static_cast<int>(linked.size()) < min) return {false, summary + ", needs " + std::to_string(min)};
  if (static_cast<int>(values.size()) < minDistinct) {
    return {false, summary + ", across " + std::to_string(values.size()) + " of " + std::to_string(minDistinct) + " " + distinct};
  }
  return {true, summary};
}

Verdict Property(Rule& rule, const Request& request) {
  const std::string type = rule.Text("type");
  const std::string name = rule.OptionalText("name");
  const std::string path = rule.Text("path");
  const Expectation expected(rule);
  rule.Done();

  std::size_t seen = 0;
  for (const json* r : ResourcesOfType(request.resources, type)) {
    if (!name.empty() && String(*r, "name") != name) continue;
    ++seen;
    const json& value = Path(Member(*r, "values"), path);
    if (!expected.Met(value)) {
      return {false, String(*r, "address") + ": " + path + " is " + Show(value) + ", needs " + expected.Wanted()};
    }
  }
  if (seen == 0) {
    return {false, "no " + TypeWord(type) + (name.empty() ? "" : " named " + name) + " on the canvas"};
  }
  return {true, path + " is " + expected.Wanted() + " on " + Plural(seen, TypeWord(type))};
}

bool Covers(const json& ingress, int port) {
  if (String(ingress, "protocol") == "-1") return true;
  const json& from = Member(ingress, "from_port");
  const json& to = Member(ingress, "to_port");
  return from.is_number_integer() && to.is_number_integer() && from.get<int>() <= port && port <= to.get<int>();
}

bool IsAnywhere(const std::string& cidr) {
  if (cidr == "::/0") return true;
  auto parsed = ParseCidr(cidr);
  return parsed && parsed->bits == 0;
}

Verdict NoPublicPort(Rule& rule, const Request& request) {
  const int port = rule.Port("port");
  rule.Done();
  std::string allowed;
  for (const json* group : ResourcesOfType(request.resources, "aws_security_group")) {
    int number = 0;
    for (const auto& ingress : Member(Member(*group, "values"), "ingress")) {
      ++number;
      if (!Covers(ingress, port)) continue;
      for (const auto& block : Member(ingress, "cidr_blocks")) {
        const std::string cidr = block.is_string() ? block.get<std::string>() : std::string();
        if (IsAnywhere(cidr)) {
          return {false, String(*group, "address") + " rule " + std::to_string(number) + " allows " + cidr + " on port " +
                             std::to_string(port)};
        }
        if (allowed.empty()) allowed = String(*group, "address") + ": port " + std::to_string(port) + " open to " + cidr + " only";
      }
    }
  }
  return {true, allowed.empty() ? "port " + std::to_string(port) + " is closed to the internet" : allowed};
}

// Every instance (or the named one) must have an attached security group that
// lets `from_cidr` reach the port.
Verdict PortOpen(Rule& rule, const Request& request) {
  const int port = rule.Port("port");
  const std::string name = rule.OptionalText("instance");
  const std::string fromText = rule.OptionalText("from_cidr");
  rule.Done();
  std::optional<Cidr> from;
  if (!fromText.empty()) {
    from = ParseCidr(fromText);
    if (!from) rule.Fail("from_cidr is not a CIDR");
  }
  const std::string what = "port " + std::to_string(port) + (fromText.empty() ? "" : " from " + fromText);

  std::size_t seen = 0;
  for (const json* instance : ResourcesOfType(request.resources, "aws_instance")) {
    if (!name.empty() && String(*instance, "name") != name) continue;
    ++seen;
    bool open = false;
    const json& groups = Member(Member(*instance, "values"), "security_groups");
    for (const auto& address : groups) {
      const json* group = address.is_string() ? ResourceAt(request.resources, address.get<std::string>()) : nullptr;
      if (!group) continue;
      for (const auto& ingress : Member(Member(*group, "values"), "ingress")) {
        if (!Covers(ingress, port)) continue;
        for (const auto& block : Member(ingress, "cidr_blocks")) {
          auto allowed = block.is_string() ? ParseCidr(block.get<std::string>()) : std::nullopt;
          if (allowed && (!from || allowed->Contains(*from))) open = true;
        }
      }
    }
    if (!open) {
      if (groups.empty()) return {false, String(*instance, "address") + " has no security group attached"};
      return {false, String(*instance, "address") + " does not accept " + what};
    }
  }
  if (seen == 0) return {false, "no instance" + (name.empty() ? "" : " named " + name) + " on the canvas"};
  return {true, Plural(seen, "instance") + " accept " + what};
}

// Each child's block sits inside the block of the parent it is linked to, and
// children of one parent do not overlap.
Verdict CidrWithin(Rule& rule, const Request& request) {
  const std::string childType = rule.Text("child");
  const std::string link = rule.Text("parent_key");
  rule.Done();

  std::map<std::string, std::vector<std::pair<std::string, Cidr>>> byParent;
  const auto children = ResourcesOfType(request.resources, childType);
  if (children.empty()) return {false, "no " + TypeWord(childType) + " on the canvas"};
  for (const json* child : children) {
    const std::string address = String(*child, "address");
    const std::string parentAddress = String(Member(*child, "values"), link.c_str());
    const json* parent = parentAddress.empty() ? nullptr : ResourceAt(request.resources, parentAddress);
    if (!parent) return {false, address + " is not linked to a " + link};
    const std::string block = String(Member(*child, "values"), "cidr_block");
    const std::string outer = String(Member(*parent, "values"), "cidr_block");
    auto inner = ParseCidr(block);
    auto whole = ParseCidr(outer);
    if (!inner || !whole || !whole->Contains(*inner)) {
      return {false, address + " uses " + block + ", which is outside " + parentAddress + " (" + outer + ")"};
    }
    for (const auto& [other, range] : byParent[parentAddress]) {
      if (range.Overlaps(*inner)) return {false, address + " overlaps " + other};
    }
    byParent[parentAddress].emplace_back(address, *inner);
  }
  return {true, Plural(children.size(), TypeWord(childType)) + " inside the " + link + " range"};
}

Verdict Probe(Rule& rule, const Request& request) {
  const std::string probe = rule.Text("probe");
  const std::string path = rule.Text("path");
  const Expectation expected(rule);
  rule.Done();
  const json& found = Member(request.probes, probe.c_str());
  if (found.is_null()) return {false, probe + " was not found in the sandbox"};
  const json& value = Path(found, path);
  if (!expected.Met(value)) return {false, probe + ": " + path + " is " + Show(value) + ", needs " + expected.Wanted()};
  return {true, probe + ": " + path + " is " + Show(value)};
}

Verdict Apply(Rule& rule, const Request& request) {
  if (rule.name() == "count") return Count(rule, request);
  if (rule.name() == "linked") return Linked(rule, request);
  if (rule.name() == "property") return Property(rule, request);
  if (rule.name() == "no_public_port") return NoPublicPort(rule, request);
  if (rule.name() == "port_open") return PortOpen(rule, request);
  if (rule.name() == "cidr_within") return CidrWithin(rule, request);
  if (rule.name() == "probe") return Probe(rule, request);
  rule.Fail("unknown rule \"" + rule.name() + "\"");
}

void RequireShape(const Request& request) {
  if (!request.checks.is_array() || request.checks.empty()) throw BadRequest("checks must be a non-empty list");
  if (request.checks.size() > kMaxChecks) throw BadRequest("too many checks");
  if (request.mode == Mode::kLoad) return;
  if (!request.resources.is_array()) throw BadRequest("resources must be a list");
  if (!Member(request.graph, "nodes").is_array() || !Member(request.graph, "edges").is_array()) {
    throw BadRequest("graph must hold nodes and edges");
  }
}

}  // namespace

Response Evaluate(const Request& request) {
  RequireShape(request);
  // Loading runs every rule against an empty canvas: that reads all its fields,
  // so a broken rule fails here and not in front of a player.
  Request empty;
  const bool load = request.mode == Mode::kLoad;
  if (load) {
    empty.mode = Mode::kLoad;
    empty.graph = json{{"nodes", json::array()}, {"edges", json::array()}};
    empty.resources = json::array();
    empty.probes = json::object();
  }

  Response response;
  std::set<std::string> ids;
  for (const auto& check : request.checks) {
    const std::string id = String(check, "id");
    if (id.empty()) throw BadRequest("every check needs an id");
    if (!ids.insert(id).second) throw BadRequest("check \"" + id + "\": the id is used twice");
    const std::string kind = String(check, "kind");
    if (kind != "graph" && kind != "policy" && kind != "live") {
      throw BadRequest("check \"" + id + "\": kind must be graph, policy or live");
    }
    const json& rules = Member(check, "rules");
    if (!rules.is_array() || rules.empty() || rules.size() > kMaxRulesPerCheck) {
      throw BadRequest("check \"" + id + "\": rules must be a list of 1 to " + std::to_string(kMaxRulesPerCheck));
    }

    Result result;
    result.id = id;
    result.kind = kind;
    result.evaluated = !load && (kind != "live" || request.mode == Mode::kRun);
    result.pass = result.evaluated;
    for (const auto& fields : rules) {
      Rule rule(fields, id);
      if (rule.name() == "probe" && kind != "live") rule.Fail("a probe rule belongs in a live check");
      const Verdict verdict = Apply(rule, load ? empty : request);
      if (!result.evaluated) continue;
      // The first failure explains a failed check, the first rule a passed one.
      if (!verdict.pass && result.pass) {
        result.pass = false;
        result.detail = verdict.detail;
      } else if (result.pass && result.detail.empty()) {
        result.detail = verdict.detail;
      }
    }
    if (result.evaluated) {
      ++response.total;
      if (result.pass) ++response.passed;
    }
    response.results.push_back(std::move(result));
  }
  return response;
}

Request RequestFromJson(const json& document) {
  if (!document.is_object()) throw BadRequest("send one JSON object");
  Request request;
  const std::string mode = String(document, "mode");
  if (mode == "load") {
    request.mode = Mode::kLoad;
  } else if (mode == "validate") {
    request.mode = Mode::kValidate;
  } else if (mode == "run") {
    request.mode = Mode::kRun;
  } else {
    throw BadRequest("mode must be load, validate or run");
  }
  request.checks = Member(document, "checks");
  request.graph = Member(document, "graph");
  request.resources = Member(document, "resources");
  request.probes = Member(document, "probes");
  return request;
}

json ResponseToJson(const Response& response) {
  json results = json::array();
  for (const auto& r : response.results) {
    results.push_back({{"id", r.id}, {"kind", r.kind}, {"pass", r.pass}, {"evaluated", r.evaluated}, {"detail", r.detail}});
  }
  return {{"engine", kEngineVersion}, {"results", results}, {"passed", response.passed}, {"total", response.total}};
}

}  // namespace checkd
