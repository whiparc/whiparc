// The case check engine: a pure function from (checks, canvas graph, compiled
// resources, live probes) to one result per check. It reads nothing else: no
// files, no network, no clock, no state between calls.
#pragma once

#include <stdexcept>
#include <string>
#include <vector>

#include <nlohmann/json.hpp>

namespace checkd {

inline constexpr const char* kEngineVersion = "1.0.0";

enum class Mode { kLoad, kValidate, kRun };

struct Request {
  Mode mode = Mode::kValidate;
  nlohmann::json checks;     // array
  nlohmann::json graph;      // {"nodes": [], "edges": []}
  nlohmann::json resources;  // array
  nlohmann::json probes;     // object keyed by resource address
};

struct Result {
  std::string id;
  std::string kind;
  std::string detail;
  bool pass = false;
  bool evaluated = false;
};

struct Response {
  std::vector<Result> results;
  int passed = 0;
  int total = 0;
};

// Thrown for a request that cannot be graded: a broken check or malformed input.
// The message names the check where there is one.
class BadRequest : public std::runtime_error {
 public:
  using std::runtime_error::runtime_error;
};

Response Evaluate(const Request& request);

// The `checkd eval --stdin` form of a request and response.
Request RequestFromJson(const nlohmann::json& document);
nlohmann::json ResponseToJson(const Response& response);

}  // namespace checkd
