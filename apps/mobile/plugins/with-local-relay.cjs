const { withAndroidManifest, withDangerousMod, AndroidConfig } = require("expo/config-plugins");
const { mkdir, writeFile } = require("node:fs/promises");
const { join } = require("node:path");

module.exports = (config) => {
  config = withAndroidManifest(config, (mod) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    const resource = "@xml/agent_rc_network_security";
    const existing = application.$["android:networkSecurityConfig"];
    if (existing && existing !== resource) throw new Error("A different Android network security configuration is already installed");
    application.$["android:networkSecurityConfig"] = resource;
    return mod;
  });
  return withDangerousMod(config, ["android", async (mod) => {
    const directory = join(mod.modRequest.platformProjectRoot, "app/src/main/res/xml");
    await mkdir(directory, { recursive: true });
    // Match the core relay URL policy: only explicit local-development hosts may use ws://.
    await writeFile(join(directory, "agent_rc_network_security.xml"), `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
    <domain includeSubdomains="false">::1</domain>
    <domain includeSubdomains="false">10.0.2.2</domain>
  </domain-config>
</network-security-config>
`);
    return mod;
  }]);
};
