import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Edge, Node } from "@xyflow/react";
import { findMissingFields, findUpstreamClone, localFileCautions, SANDBOX_AMI } from "../readiness";
import { generateTerraformFiles } from "../bundleGenerator";
import { edge, node } from "./fixtures";

interface SharedCase {
  name: string;
  nodes: Node[];
  edges: Edge[];
  issues: { nodeId: string; field: string }[];
}

// The same file the Go implementation is tested against, so the browser cannot
// say "ready" for a canvas the server refuses, or the other way round.
const cases: SharedCase[] = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../../../api/readiness/testdata/cases.json", import.meta.url)), "utf8"),
);

describe("findMissingFields matches the server's rules", () => {
  it("has the shared cases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(20);
  });

  it.each(cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const got = findMissingFields(c.nodes, c.edges);
    expect(got.map((i) => ({ nodeId: i.nodeId, field: i.field }))).toEqual(c.issues);
    for (const i of got) {
      expect(i.label).not.toBe("");
      expect(i.message).not.toBe("");
    }
  });
});

describe("findUpstreamClone", () => {
  it("prefers the nearest clone", () => {
    const nodes = [node("git_clone_1", {}), node("git_clone_2", {}), node("deploy-node-app_1", {})];
    const edges = [edge("git_clone_1", "git_clone_2"), edge("git_clone_2", "deploy-node-app_1")];
    expect(findUpstreamClone("deploy-node-app_1", nodes, edges)?.id).toBe("git_clone_2");
  });
});

describe("localFileCautions", () => {
  it("names the steps that need a file the runner does not have", () => {
    const cautions = localFileCautions([
      node("copy-env_1", { label: "Copy .env File" }),
      node("file_copy_1", { label: "Copy File" }),
      node("nginx_1", { label: "Install Nginx" }),
      node("file_copy_2", { label: "Custom", isCustom: true }),
    ]);
    expect(cautions).toHaveLength(2);
    expect(cautions[0]).toContain("Copy .env File");
    expect(cautions[1]).toContain("Copy File");
  });
});

// The live-deploy rule is only right while this is the image the generator
// falls back to.
describe("SANDBOX_AMI", () => {
  it("is the generator's fallback image", () => {
    const { mainTf } = generateTerraformFiles([node("aws_instance.web_server_1", { tech: "Terraform", parameters: {} })], []);
    expect(mainTf).toContain(`"${SANDBOX_AMI}"`);
  });
});
