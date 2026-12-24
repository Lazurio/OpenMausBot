import { describe, expect, it } from "vitest";

import { SURFACE_PROMPT } from "./surface.ts";

describe("SURFACE_PROMPT", () => {
  it("says that MausBot has no screen tools, without denying the Environment's", () => {
    expect(SURFACE_PROMPT).toContain("mounts no tools of its own for this computer's screen");
    expect(SURFACE_PROMPT).toContain("the Environment's `computer` tools, when your tool list has them");
    expect(SURFACE_PROMPT).toContain("never claim to have opened or checked such a program");
  });

  it("does not let missing screen tools be taken for a missing browser", () => {
    expect(SURFACE_PROMPT).toMatch(/Web pages and running web apps need no screen tools: .+ Environment browser whenever these instructions give you one/);
  });

  it("never offers a computer to choose, a place to pin or a browser of MausBot's own", () => {
    expect(SURFACE_PROMPT).not.toMatch(/select_computer|Local VM|cloud computer|pinned|Works on|built-in browser|Browser tab|computer server's tools/);
  });
});
