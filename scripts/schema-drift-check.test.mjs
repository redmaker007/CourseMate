import { describe, expect, it } from "vitest";

import { buildMigrationCatalog, diffCatalogs, parseRemoteCatalog } from "./schema-drift-check.mjs";

describe("schema drift check", () => {
  it("parses CLI JSON output and plain arrays", () => {
    expect(parseRemoteCatalog('{"boundary":"x","rows":[{"line":"table a kind=r"}]}')).toEqual(["table a kind=r"]);
    expect(parseRemoteCatalog('["table a kind=r"]')).toEqual(["table a kind=r"]);
    expect(() => parseRemoteCatalog('{"rows":null}')).toThrow();
  });

  it("reports lines on either side and ignores PGlite NOT NULL constraint rows", () => {
    const result = diffCatalogs(
      ["table a kind=r", "funcpriv f() service_role=true"],
      ["table a kind=r", "funcpriv f() service_role=false", "constraint a.a_id_not_null NOT NULL id"],
    );
    expect(result).toEqual({
      onlyRemote: ["funcpriv f() service_role=true"],
      onlyMigrations: ["funcpriv f() service_role=false"],
      compared: 2,
    });
  });

  it("builds a catalog from the full migration chain", async () => {
    const lines = await buildMigrationCatalog();
    // 搬库曾丢失的触发器必须在清单里，否则比对发现不了同类问题。
    expect(lines).toContain(
      "trigger auth.users.bind_member_account_after_email_confirmation enabled=O fn=bind_verified_email_to_member_account",
    );
    expect(lines).toContain(
      "funcpriv eligible_direct_message_cleanup(evaluation_time timestamp with time zone) service_role=false",
    );
    expect(lines.some((line) => line.startsWith("policy "))).toBe(true);
  }, 120_000);
});
