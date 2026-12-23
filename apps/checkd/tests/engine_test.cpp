#include <gtest/gtest.h>

#include "engine.hpp"

namespace {

using checkd::BadRequest;
using checkd::Mode;
using nlohmann::json;

// Made-up content only: real cases do not belong in this repository.
json Resources() {
  return json::parse(R"([
    {"address":"aws_vpc.main","type":"aws_vpc","name":"main","node":"v","values":{"cidr_block":"10.0.0.0/16"}},
    {"address":"aws_subnet.a","type":"aws_subnet","name":"a","node":"s1",
     "values":{"vpc":"aws_vpc.main","cidr_block":"10.0.1.0/24"}},
    {"address":"aws_subnet.b","type":"aws_subnet","name":"b","node":"s2",
     "values":{"vpc":"aws_vpc.main","cidr_block":"10.0.2.0/24"}},
    {"address":"aws_security_group.web","type":"aws_security_group","name":"web","node":"g","values":{"ingress":[
      {"protocol":"tcp","from_port":80,"to_port":80,"cidr_blocks":["0.0.0.0/0"]},
      {"protocol":"tcp","from_port":22,"to_port":22,"cidr_blocks":["10.0.0.0/16"]}]}},
    {"address":"aws_instance.app","type":"aws_instance","name":"app","node":"i",
     "values":{"subnet":"aws_subnet.a","security_groups":["aws_security_group.web"],"instance_type":"t3.micro"}}
  ])");
}

json Graph() {
  return json::parse(R"({
    "nodes":[
      {"id":"v","type":"aws_vpc","name":"main","props":{}},
      {"id":"s1","type":"aws_subnet","name":"a","props":{"availabilityZone":"us-east-1a"}},
      {"id":"s2","type":"aws_subnet","name":"b","props":{"availabilityZone":"us-east-1b"}}],
    "edges":[{"from":"v","to":"s1"},{"from":"v","to":"s2"}]
  })");
}

checkd::Response Grade(const json& rules, const std::string& kind = "policy", Mode mode = Mode::kValidate,
                       const json& resources = Resources(), const json& probes = json::object()) {
  checkd::Request request;
  request.mode = mode;
  request.checks = json::array({{{"id", "c1"}, {"kind", kind}, {"rules", rules}}});
  request.graph = Graph();
  request.resources = resources;
  request.probes = probes;
  return checkd::Evaluate(request);
}

checkd::Result One(const char* rule) { return Grade(json::array({json::parse(rule)})).results.at(0); }

TEST(NoPublicPort, PassesWhenRestrictedAndNamesTheOpenRule) {
  EXPECT_TRUE(One(R"({"rule":"no_public_port","port":22})").pass);
  const auto open = One(R"({"rule":"no_public_port","port":80})");
  EXPECT_FALSE(open.pass);
  EXPECT_EQ(open.detail, "aws_security_group.web rule 1 allows 0.0.0.0/0 on port 80");
}

TEST(NoPublicPort, ASplitInternetRuleWithZeroBitsStillCounts) {
  json resources = Resources();
  resources[3]["values"]["ingress"][1]["cidr_blocks"] = {"5.6.7.8/0"};
  const auto response = Grade(json::array({{{"rule", "no_public_port"}, {"port", 22}}}), "policy", Mode::kValidate, resources);
  EXPECT_FALSE(response.results[0].pass);
}

TEST(NoPublicPort, AllTrafficRuleCoversEveryPort) {
  json resources = Resources();
  resources[3]["values"]["ingress"] = json::parse(R"([{"protocol":"-1","from_port":0,"to_port":0,"cidr_blocks":["0.0.0.0/0"]}])");
  EXPECT_FALSE(Grade(json::array({{{"rule", "no_public_port"}, {"port", 22}}}), "policy", Mode::kValidate, resources)
                   .results[0]
                   .pass);
}

TEST(PortOpen, NeedsAnAttachedGroupThatCoversTheSource) {
  EXPECT_TRUE(One(R"({"rule":"port_open","port":80,"from_cidr":"0.0.0.0/0"})").pass);
  EXPECT_TRUE(One(R"({"rule":"port_open","port":22,"from_cidr":"10.0.2.0/24"})").pass);
  EXPECT_FALSE(One(R"({"rule":"port_open","port":22,"from_cidr":"0.0.0.0/0"})").pass);
  EXPECT_FALSE(One(R"({"rule":"port_open","port":8080})").pass);

  json detached = Resources();
  detached[4]["values"]["security_groups"] = json::array();
  const auto result =
      Grade(json::array({{{"rule", "port_open"}, {"port", 80}}}), "graph", Mode::kValidate, detached).results[0];
  EXPECT_EQ(result.detail, "aws_instance.app has no security group attached");
}

TEST(Linked, CountsDistinctValues) {
  EXPECT_TRUE(One(R"({"rule":"linked","from":"aws_vpc","to":"aws_subnet","min":2,"distinct":"availabilityZone","min_distinct":2})").pass);
  EXPECT_FALSE(One(R"({"rule":"linked","from":"aws_vpc","to":"aws_subnet","min":3})").pass);
}

TEST(CidrWithin, RefusesOutsideAndOverlappingBlocks) {
  const json rules = json::parse(R"([{"rule":"cidr_within","child":"aws_subnet","parent_key":"vpc"}])");
  EXPECT_TRUE(Grade(rules, "graph").results[0].pass);
  json outside = Resources();
  outside[1]["values"]["cidr_block"] = "10.1.1.0/24";
  EXPECT_FALSE(Grade(rules, "graph", Mode::kValidate, outside).results[0].pass);
  json overlap = Resources();
  overlap[2]["values"]["cidr_block"] = "10.0.1.128/25";
  EXPECT_EQ(Grade(rules, "graph", Mode::kValidate, overlap).results[0].detail, "aws_subnet.b overlaps aws_subnet.a");
}

TEST(PropertyAndCount, ReportWhatTheyFound) {
  EXPECT_TRUE(One(R"({"rule":"property","type":"aws_instance","path":"instance_type","in":["t3.micro","t3.small"]})").pass);
  EXPECT_FALSE(One(R"({"rule":"property","type":"aws_instance","name":"other","path":"instance_type","equals":"t3.micro"})").pass);
  EXPECT_TRUE(One(R"({"rule":"count","type":"aws_subnet","min":2,"max":2})").pass);
  EXPECT_FALSE(One(R"({"rule":"count","type":"aws_s3_bucket"})").pass);
}

TEST(LiveChecks, AreLeftOutOfValidateAndGradedOnRun) {
  const json rules = json::parse(R"([{"rule":"probe","probe":"aws_instance.app","path":"instance_state","equals":"running"}])");
  const auto validate = Grade(rules, "live");
  EXPECT_FALSE(validate.results[0].evaluated);
  EXPECT_FALSE(validate.results[0].pass);
  EXPECT_EQ(validate.total, 0);

  const json probes = {{"aws_instance.app", {{"instance_state", "running"}}}};
  const auto run = Grade(rules, "live", Mode::kRun, Resources(), probes);
  EXPECT_TRUE(run.results[0].pass);
  EXPECT_EQ(run.passed, 1);
  EXPECT_FALSE(Grade(rules, "live", Mode::kRun).results[0].pass);
}

TEST(Load, RefusesBrokenChecksAndNamesThem) {
  auto load = [](const char* rules, const char* kind = "policy") {
    return Grade(json::parse(rules), kind, Mode::kLoad);
  };
  EXPECT_EQ(load(R"([{"rule":"no_public_port","port":22}])").total, 0);
  EXPECT_THROW(load(R"([{"rule":"nope"}])"), BadRequest);
  EXPECT_THROW(load(R"([{"rule":"no_public_port"}])"), BadRequest);
  EXPECT_THROW(load(R"([{"rule":"no_public_port","port":22,"prot":23}])"), BadRequest);
  EXPECT_THROW(load(R"([{"rule":"count","type":7}])"), BadRequest);
  EXPECT_THROW(load(R"([{"rule":"probe","probe":"a","path":"b","equals":1}])"), BadRequest);
  EXPECT_THROW(load("[]"), BadRequest);
  try {
    load(R"([{"rule":"nope"}])");
  } catch (const BadRequest& e) {
    EXPECT_NE(std::string(e.what()).find("c1"), std::string::npos);
  }
}

TEST(Json, StdinFormRoundTrips) {
  const auto request = checkd::RequestFromJson(json::parse(R"({"mode":"validate",
    "checks":[{"id":"c","kind":"graph","rules":[{"rule":"count","type":"aws_vpc"}]}],
    "graph":{"nodes":[],"edges":[]},
    "resources":[{"address":"aws_vpc.a","type":"aws_vpc","name":"a","values":{}}]})"));
  const json out = checkd::ResponseToJson(checkd::Evaluate(request));
  EXPECT_EQ(out["passed"], 1);
  EXPECT_EQ(out["engine"], checkd::kEngineVersion);
  EXPECT_THROW(checkd::RequestFromJson(json::parse(R"({"mode":"x"})")), BadRequest);
}

TEST(Robustness, WrongTypesInResourcesDoNotThrow) {
  const json junk = json::parse(R"([1, "x", {"type":"aws_security_group","values":7},
    {"type":"aws_instance","address":"aws_instance.a","values":{"security_groups":[3,"none"]}}])");
  EXPECT_NO_THROW(Grade(json::array({{{"rule", "port_open"}, {"port", 80}}}), "policy", Mode::kValidate, junk));
  EXPECT_NO_THROW(Grade(json::array({{{"rule", "no_public_port"}, {"port", 22}}}), "policy", Mode::kValidate, junk));
}

}  // namespace
