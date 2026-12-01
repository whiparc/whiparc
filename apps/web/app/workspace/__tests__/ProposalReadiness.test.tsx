import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReadinessSummary } from "../ProposalReadiness";

const render = (over: Partial<React.ComponentProps<typeof ReadinessSummary>> = {}) =>
  renderToStaticMarkup(<ReadinessSummary missing={[]} cautions={[]} {...over} />);

describe("ReadinessSummary", () => {
  it("names the sandbox quietly and a live account loudly", () => {
    const sandbox = render({ target: { live: false, region: "ap-south-1", existing: false } });
    expect(sandbox).toContain("the LocalStack sandbox");
    expect(sandbox).toContain("ap-south-1");
    expect(sandbox).toContain('data-live="false"');
    const live = render({ target: { live: true, region: "eu-west-1", existing: true } });
    expect(live).toContain("LIVE AWS (a real, billed account)");
    expect(live).toContain("your existing AWS Target");
  });

  it("lists what to fill in, as text", () => {
    const html = render({ missing: [{ nodeId: "n", label: "<img src=x>", field: "repoUrl", message: "set the Git repository URL" }] });
    expect(html).toContain("Fill in before you deploy");
    expect(html).toContain("set the Git repository URL");
    expect(html).not.toContain("<img");
  });

  it("shows no empty blocks", () => {
    const html = render();
    expect(html).not.toContain("Fill in before you deploy");
    expect(html).not.toContain("Runs only from an exported bundle");
    expect(html).not.toContain("Deploys to");
  });
});
