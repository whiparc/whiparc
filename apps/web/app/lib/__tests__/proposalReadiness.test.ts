import { describe, expect, it } from "vitest";
import { describeProposalReadiness } from "../proposalReadiness";
import { missingMessageFor } from "../readiness";
import { awsTarget, ec2, edge, node } from "./fixtures";

const clone = (repoUrl = "") => node("git_clone_1", { tech: "Ansible", label: "Git Clone", parameters: { repoUrl } });

describe("describeProposalReadiness", () => {
  it("says where the proposal deploys and what is left to fill in", () => {
    const info = describeProposalReadiness([awsTarget("localstack", "ap-south-1"), clone()], [], 0);
    expect(info.target).toEqual({ live: false, region: "ap-south-1", existing: false });
    expect(info.missing.map((m) => `${m.nodeId} ${m.field}`)).toEqual(["git_clone_1 repoUrl"]);
    expect(info.cautions).toEqual([]);
  });

  it("asks for everything a live deploy needs, including the SSH key", () => {
    const info = describeProposalReadiness([awsTarget("aws"), ec2({ amiId: "ami-785db401" })], [], 0);
    expect(info.target?.live).toBe(true);
    expect(info.missing.map((m) => m.field).sort()).toEqual(["amiId", "credentialId", "sshKeyId"]);
  });

  it("does not ask again for an SSH key the canvas already has", () => {
    const target = node("aws_target_1", { tech: "Target", environment: "aws", credentialId: "c", sshKeyId: "k" });
    expect(describeProposalReadiness([target, ec2({ amiId: "ami-0abc1234def567890" })], [], 0).missing).toEqual([]);
  });

  // The proposal runs on the canvas's target, so its live settings apply to the
  // new nodes, and only the new nodes' problems are listed besides it.
  it("judges a proposal against an existing live target", () => {
    const existing = [node("aws_target_1", { tech: "Target", environment: "aws", credentialId: "c", sshKeyId: "k" }), node("shell_command_9", { parameters: { command: "" } })];
    const info = describeProposalReadiness([...existing, ec2({ amiId: "ami-785db401" })], [], existing.length);
    expect(info.target).toMatchObject({ live: true, existing: true });
    expect(info.missing.map((m) => m.nodeId)).toEqual(["aws_instance.web_server_1"]);
  });

  it("cautions about proposed steps that need a local file", () => {
    const info = describeProposalReadiness([node("copy-env_1", { label: "Copy .env File" })], [], 0);
    expect(info.target).toBeUndefined();
    expect(info.cautions).toHaveLength(1);
  });
});

describe("missingMessageFor", () => {
  it("gives each node its own line and follows canvas changes", () => {
    const nodes = [clone(), node("deploy-node-app_1", { label: "Deploy Node App" })];
    const edges = [edge("git_clone_1", "deploy-node-app_1")];
    expect(missingMessageFor("git_clone_1", nodes, edges)).toBe("set the Git repository URL");
    expect(missingMessageFor("deploy-node-app_1", nodes, edges)).toBe("");
    // Filling the field in gives a new array, which must not read the old answer.
    const filled = [clone("https://github.com/acme/a.git"), nodes[1]];
    expect(missingMessageFor("git_clone_1", filled, edges)).toBe("");
    expect(missingMessageFor("deploy-node-app_1", filled, [])).toContain("connect a Git Clone");
  });
});
