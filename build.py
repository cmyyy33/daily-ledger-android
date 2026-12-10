"""Build the personal APK with JDK 17+ and the official Android SDK tools."""
from pathlib import Path
import os
import secrets
import shutil
import subprocess
from zipfile import ZipFile

root = Path(__file__).resolve().parent
os.chdir(root)
build = root / ".build"
sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
tools = Path(sdk) / "build-tools/35.0.0" if sdk else build / "android-15"
platform = Path(sdk) / "platforms/android-35/android.jar" if sdk else build / "android-35/android.jar"
work = build / "package"
work.mkdir(parents=True, exist_ok=True)
generated = work / "generated"
generated.mkdir(exist_ok=True)
classes = work / "classes"
classes.mkdir(exist_ok=True)

def run(*args):
    subprocess.run(list(map(str, args)), check=True)

run(tools / "aapt2.exe", "compile", "--dir", "res", "-o", work / "resources.zip")
run(tools / "aapt2.exe", "link", "-I", platform, "--manifest", "AndroidManifest.xml",
    "-A", "assets", "--java", generated, "-o", work / "resources.apk", work / "resources.zip")
run("javac", "-encoding", "UTF-8", "--release", "8", "-classpath", platform,
    "-d", classes, *Path("src").rglob("*.java"), *generated.rglob("*.java"))
run("java", "-cp", tools / "lib/d8.jar", "com.android.tools.r8.D8",
    "--min-api", "26", "--lib", platform, "--output", work, *classes.rglob("*.class"))
unsigned = work / "unsigned.apk"
shutil.copyfile(work / "resources.apk", unsigned)
with ZipFile(unsigned, "a") as apk:
    apk.write(work / "classes.dex", "classes.dex")
run(tools / "zipalign.exe", "-f", "4", unsigned, work / "aligned.apk")
key = build / "personal.p12"
secret = build / "personal.pass"
if not key.exists():
    password = secrets.token_urlsafe(30)
    secret.write_text(password, encoding="ascii")
    run("keytool", "-genkeypair", "-keystore", key, "-storetype", "PKCS12", "-storepass:file", secret,
        "-alias", "ledger", "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000", "-dname", "CN=Daily Ledger")
apk = root / "日常账本.apk"
signer = tools / "lib/apksigner.jar"
run("java", "-jar", signer, "sign", "--ks", key, "--ks-pass", "file:" + str(secret),
    "--v4-signing-enabled", "false", "--out", apk, work / "aligned.apk")
run("java", "-jar", signer, "verify", "--verbose", apk)
print(apk)

