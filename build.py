"""Build the Android APK with JDK 17+ and the official Android SDK tools (Windows / Linux / macOS)."""
from pathlib import Path
import argparse
import hashlib
import os
import secrets
import shutil
import subprocess
from zipfile import ZipFile

EXE = ".exe" if os.name == "nt" else ""


def version_key(name: str):
    parts = []
    for token in name.replace("-", ".").split("."):
        parts.append((0, int(token)) if token.isdigit() else (1, token))
    return parts


def resolve_sdk_paths(root: Path, build: Path):
    sdk_env = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not sdk_env:
        return build / "android-15", build / "android-35/android.jar"
    sdk = Path(sdk_env)

    bt_version = os.environ.get("ANDROID_BUILD_TOOLS")
    if bt_version:
        tools = sdk / "build-tools" / bt_version
    else:
        bt_root = sdk / "build-tools"
        candidates = [p for p in bt_root.iterdir() if p.is_dir()] if bt_root.is_dir() else []
        tools = sorted(candidates, key=lambda p: version_key(p.name))[-1] if candidates else bt_root / "35.0.0"

    plat_version = os.environ.get("ANDROID_PLATFORM")
    if plat_version:
        platform = sdk / "platforms" / plat_version / "android.jar"
    else:
        plat_root = sdk / "platforms"
        candidates = [p for p in plat_root.iterdir() if (p / "android.jar").is_file()] if plat_root.is_dir() else []
        platform = (sorted(candidates, key=lambda p: version_key(p.name))[-1] / "android.jar") if candidates else plat_root / "android-35/android.jar"

    return tools, platform


def run(*args):
    subprocess.run(list(map(str, args)), check=True)


def main():
    parser = argparse.ArgumentParser(description="Build Daily Ledger Android APK")
    parser.add_argument("--debug", action="store_true", help="Compile DEX in debug mode instead of release mode")
    parser.add_argument("--out", default="dist/日常账本.apk", help="Output APK path (default: dist/日常账本.apk)")
    parser.add_argument("--local-inputs", type=Path, help="Existing local .build directory containing release signing files and optional SDK tools")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent
    os.chdir(root)
    build = root / ".build"
    inputs = args.local_inputs.resolve() if args.local_inputs else build
    tools, platform = resolve_sdk_paths(root, inputs)

    work = build / "package"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    generated = work / "generated"
    generated.mkdir(exist_ok=True)
    classes = work / "classes"
    classes.mkdir(exist_ok=True)

    aapt2 = tools / f"aapt2{EXE}"
    zipalign = tools / f"zipalign{EXE}"
    d8_jar = tools / "lib" / "d8.jar"
    apksigner_jar = tools / "lib" / "apksigner.jar"

    run(aapt2, "compile", "--dir", "res", "-o", work / "resources.zip")
    run(aapt2, "link", "-I", platform, "--manifest", "AndroidManifest.xml",
        "-A", "assets", "--java", generated, "-o", work / "resources.apk", work / "resources.zip")
    run("javac", "-encoding", "UTF-8", "--release", "8", "-classpath", platform,
        "-d", classes, *sorted(Path("src").rglob("*.java")), *sorted(generated.rglob("*.java")))

    d8_cmd = ["java", "-cp", d8_jar, "com.android.tools.r8.D8"]
    if not args.debug:
        d8_cmd.append("--release")
    d8_cmd.extend(["--min-api", "26", "--lib", platform, "--output", work, *sorted(classes.rglob("*.class"))])
    run(*d8_cmd)

    unsigned = work / "unsigned.apk"
    shutil.copyfile(work / "resources.apk", unsigned)
    with ZipFile(unsigned, "a") as apk_zip:
        apk_zip.write(work / "classes.dex", "classes.dex")
    run(zipalign, "-f", "4", unsigned, work / "aligned.apk")

    ks_env = os.environ.get("SIGNING_KEYSTORE")
    pw_env = os.environ.get("SIGNING_PASSWORD")
    if args.local_inputs:
        key, secret = inputs / "personal.p12", inputs / "personal.pass"
        if not key.is_file() or not secret.is_file():
            raise SystemExit("缺少原签名文件，请检查 --local-inputs")
    elif ks_env and pw_env:
        key = Path(ks_env)
        secret = work / "ci.pass"
        secret.write_text(pw_env, encoding="utf-8")
    else:
        key = build / "personal.p12"
        secret = build / "personal.pass"
        if not key.exists():
            password = secrets.token_urlsafe(30)
            secret.write_text(password, encoding="ascii")
            run("keytool", "-genkeypair", "-keystore", key, "-storetype", "PKCS12", "-storepass:file", secret,
                "-alias", "ledger", "-keyalg", "RSA", "-keysize", "3072", "-validity", "10000", "-dname", "CN=Daily Ledger")

    apk = (root / args.out).resolve()
    apk.parent.mkdir(parents=True, exist_ok=True)
    run("java", "-jar", apksigner_jar, "sign", "--ks", key, "--ks-pass", "file:" + str(secret),
        "--v4-signing-enabled", "false", "--out", apk, work / "aligned.apk")
    run("java", "-jar", apksigner_jar, "verify", "--verbose", apk)

    digest = hashlib.sha256(apk.read_bytes()).hexdigest()
    checksum_file = apk.parent / "SHA256SUMS.txt"
    checksum_file.write_text(f"{digest}  {apk.name}\n", encoding="utf-8")
    print(f"Built: {apk}")
    print(f"SHA-256: {digest}")


if __name__ == "__main__":
    main()
