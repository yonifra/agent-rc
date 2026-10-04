const { withAppBuildGradle } = require("expo/config-plugins");

const marker = "// agent-rc: upload-key signing";
const signing = `
${marker}
def agentRcPlayRelease = System.getenv("AGENT_RC_PLAY_RELEASE") == "1"
if (agentRcPlayRelease) {
    def signingVariables = ["ANDROID_UPLOAD_STORE_FILE", "ANDROID_UPLOAD_STORE_PASSWORD",
                            "ANDROID_UPLOAD_KEY_ALIAS", "ANDROID_UPLOAD_KEY_PASSWORD"]
    def missing = signingVariables.findAll { !System.getenv(it) }
    if (!missing.isEmpty()) {
        throw new GradleException("Play signing requires: " + missing.join(", "))
    }
    def uploadKey = file(System.getenv("ANDROID_UPLOAD_STORE_FILE"))
    if (!uploadKey.isFile()) {
        throw new GradleException("Play upload keystore does not exist")
    }
    android {
        signingConfigs {
            upload {
                storeFile uploadKey
                storePassword System.getenv("ANDROID_UPLOAD_STORE_PASSWORD")
                keyAlias System.getenv("ANDROID_UPLOAD_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_UPLOAD_KEY_PASSWORD")
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.upload
            }
        }
    }
}
// agent-rc: end upload-key signing
`;

module.exports = (config) => withAppBuildGradle(config, (mod) => {
  if (mod.modResults.language !== "groovy") throw new Error("Play signing requires the supported Groovy Expo template");
  const source = mod.modResults.contents;
  const block = /\/\/ agent-rc: upload-key signing[\s\S]*?\/\/ agent-rc: end upload-key signing\n?/;
  if (source.includes(marker) && !block.test(source)) throw new Error("Incomplete existing upload signing block");
  mod.modResults.contents = source.includes(marker) ? source.replace(block, signing.trimStart()) : source.trimEnd() + "\n" + signing;
  return mod;
});
