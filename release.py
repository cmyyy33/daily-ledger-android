"""Publish the Android ledger from a clean local main; signing stays on this computer."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

from build import EXE, resolve_sdk_paths

ROOT = Path(__file__).resolve().parent
REPO = "cmyyy33/daily-ledger-android"
URL = "https://github.com/" + REPO
APK = "日常账本.apk"
SIGNER = "8d3271ba9fa7848339571ee2320a7ad55688101408852ca5f926cd48004d5cb2"
ANDROID = "{http://schemas.android.com/apk/res/android}"
GIT = ["git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def output(*args, cwd=ROOT):
    return subprocess.check_output(args, cwd=cwd).decode("utf-8").strip()


def run(*args, cwd=ROOT):
    subprocess.run(args, cwd=cwd, check=True)


def git(*args, cwd=ROOT):
    return output(*GIT, *args, cwd=cwd)


def remote_tag(tag):
    return git("ls-remote", "--refs", URL, "refs/tags/" + tag)


def fetch_main():
    git("fetch", URL, "refs/heads/main:refs/remotes/origin/main")


def manifest(data):
    node = ET.fromstring(data)
    require(node.get("package") == "cn.richang.ledger", "应用包名不匹配")
    return node.attrib[ANDROID+"versionName"], int(node.attrib[ANDROID+"versionCode"])


def numeric(version):
    return tuple(map(int, version.split(".")))


def inspect(apk, version, code):
    tools, _ = resolve_sdk_paths(ROOT, ROOT / ".build")
    certs = output("java", "-jar", tools/"lib/apksigner.jar", "verify", "--print-certs", apk)
    require(re.findall(r"Signer #\d+ certificate SHA-256 digest: ([0-9a-f]+)", certs) == [SIGNER], "APK 签名与原版不一致")
    badging = output(tools/("aapt2"+EXE), "dump", "badging", apk).splitlines()[0]
    require(f"name='cn.richang.ledger' versionCode='{code}' versionName='{version}'" in badging, "APK 包名或版本不匹配")
    run(tools/("zipalign"+EXE), "-c", "4", apk)


def readme(text, version, notes):
    header, rest = text.split("## 下载与安装", 1)
    head, count = re.subn(r"当前版本为 [\d.]+(?=，)", "当前版本为 "+version, header)
    require(count == 1, "README 版本字段缺失")
    _, tail = rest.split("\n## 功能", 1)
    tag = "v"+version
    base = f"{URL}/releases/download/{tag}"
    return (head + "## 下载与安装\n\n" + f"[下载 {tag} 安卓安装包]({base}/daily-ledger-{tag}.apk) · "
            + f"[校验文件]({base}/SHA256SUMS.txt) · [所有版本]({URL}/releases)\n\n"
            + "在安卓手机上打开 APK 即可安装。已安装原签名版本的用户可直接覆盖更新。\n\n"
            + f"## {tag} 更新\n\n{notes.strip()}\n\n## 功能" + tail)


def prepare(stage, version, notes):
    # The clone includes committed source changes, and keeps trial builds out of the working tree.
    git("clone", "--quiet", "--no-local", "--single-branch", "-b", "main", str(ROOT), str(stage))
    path = stage/"AndroidManifest.xml"
    xml = path.read_text("utf-8")
    remote_version, remote_code = manifest(git("show", "origin/main:AndroidManifest.xml"))
    latest = json.loads(output("gh","api",f"repos/{REPO}/releases/latest"))["tag_name"]
    require(re.fullmatch(r"v\d+(?:\.\d+){1,2}", latest), "无法读取上一正式版本")
    git("fetch", URL, "refs/tags/"+latest)
    last_version, last_code = manifest(git("show","FETCH_HEAD:AndroidManifest.xml"))
    require(numeric(version) > numeric(last_version) and numeric(version) >= numeric(remote_version), "版本号必须高于上一正式版，且不得回退 main")
    local_version, local_code = manifest(xml)
    require(local_version in (version, remote_version), "本地清单版本与发布请求不同")
    code = max(last_code+1, remote_code + int(remote_version != version), local_code)
    xml = re.sub(r'android:versionName="[^"]+"', f'android:versionName="{version}"', xml, count=1)
    path.write_text(re.sub(r'android:versionCode="\d+"', f'android:versionCode="{code}"', xml, count=1), encoding="utf-8")
    doc = stage/"README.md"
    doc.write_text(readme(doc.read_text("utf-8"), version, notes), encoding="utf-8")
    run("node", "--test", "tests/model.test.mjs", cwd=stage)
    run(sys.executable, "-X", "utf8", "build.py", "--local-inputs", ROOT/".build", cwd=stage)
    apk = stage/"dist"/APK
    inspect(apk, version, code)
    shutil.copyfile(apk, stage/APK)
    git("add", "--", "README.md", "AndroidManifest.xml", cwd=stage)
    git("add", "-f", "--", APK, cwd=stage)
    git("-c", "user.name=cmyyy33", "-c", "user.email=361490307+cmyyy33@users.noreply.github.com",
        "commit", "-qm", "发布日常账本 v"+version, cwd=stage)
    return git("rev-parse", "HEAD", cwd=stage)


def verify_assets(directory, tag, main_bytes, code):
    name = "daily-ledger-"+tag+".apk"
    directory.mkdir()
    run("gh", "release", "download", tag, "-R", REPO, "-D", directory, "-p", name, "-p", "SHA256SUMS.txt")
    apk = directory/name
    digest = hashlib.sha256(main_bytes).hexdigest()
    require(apk.read_bytes() == main_bytes, "Release APK 与远端 main 根目录 APK 不同")
    require((directory/"SHA256SUMS.txt").read_text("utf-8").strip() == f"{digest}  {name}", "Release 校验文件不匹配")
    inspect(apk, tag[1:], code)
    return digest


def complete(tmp, version, verify_only):
    tag = "v"+version
    fetch_main()
    git("fetch", URL, "refs/tags/"+tag)
    commit = git("rev-parse", "FETCH_HEAD^{commit}")
    git("merge-base", "--is-ancestor", commit, "origin/main")
    v, code = manifest(git("show", "origin/main:AndroidManifest.xml"))
    require(version == v, "远端 main 已经是其他版本，停止发布")
    git("diff", "--exit-code", commit, "origin/main", "--", "AndroidManifest.xml", "src", "assets", "res")
    if git("ls-tree", "--name-only", commit, "--", APK):
        git("diff", "--exit-code", commit, "origin/main", "--", APK)
    main_bytes = subprocess.check_output(["git","show","origin/main:"+APK], cwd=ROOT)
    doc = git("show", "origin/main:README.md")
    name = f"daily-ledger-{tag}.apk"
    base = f"{URL}/releases/download/{tag}/"
    require(base+name in doc and base+"SHA256SUMS.txt" in doc and f"## {tag} 更新\n" in doc, "远端 README 与发布版本不同")
    query = ["gh","release","view",tag,"-R",REPO,"--json","isDraft,isPrerelease,url"]
    result = subprocess.run(query, capture_output=True, text=True, encoding="utf-8")
    if result.returncode:
        require(not verify_only and "release not found" in result.stderr.lower(), result.stderr)
        notes = tmp/"notes.md"
        notes.write_text(doc.split(f"## {tag} 更新\n",1)[1].split("\n## ",1)[0].strip(), encoding="utf-8")
        run("gh","release","create",tag,"-R",REPO,"--verify-tag","--draft","--title","日常账本 "+tag,"--notes-file",notes)
        draft = True
    else:
        info = json.loads(result.stdout)
        require(not info["isPrerelease"], "该标签已存在预发布版，请先核对")
        draft = info["isDraft"]
    if draft:
        require(not verify_only, "Release 仍处于草稿状态")
        apk = tmp/name
        apk.write_bytes(main_bytes)
        inspect(apk, version, code)
        checksum = tmp/"SHA256SUMS.txt"
        checksum.write_bytes((hashlib.sha256(main_bytes).hexdigest()+"  "+name+"\n").encode())
        uploaded = json.loads(output("gh","release","view",tag,"-R",REPO,"--json","assets"))["assets"]
        names = {asset["name"] for asset in uploaded}
        missing = [file for file in (apk,checksum) if file.name not in names]
        if missing:
            run("gh","release","upload",tag,*missing,"-R",REPO)
        verify_assets(tmp/"draft",tag,main_bytes,code)
        run("gh","release","edit",tag,"-R",REPO,"--draft=false","--latest")
    info = json.loads(output(*query))
    require(not info["isDraft"] and not info["isPrerelease"], "Release 尚未正式发布")
    digest = verify_assets(tmp/"published",tag,main_bytes,code)
    print(info["url"], "\nSHA-256:", digest)


def main():
    cli = argparse.ArgumentParser(description="构建、发布并核验日常账本 Android 版")
    cli.add_argument("version", help="例如 1.14")
    cli.add_argument("--notes", help="本版更新说明")
    cli.add_argument("--notes-file", type=Path, help="UTF-8 格式的更新说明")
    modes = cli.add_mutually_exclusive_group()
    modes.add_argument("--verify-only", action="store_true")
    modes.add_argument("--dry-run", action="store_true")
    args = cli.parse_args()
    version = args.version
    require(re.fullmatch(r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){1,2}", version), "版本格式应为 1.14 或 1.14.1")
    tag = "v"+version
    require(git("remote","get-url","origin").removesuffix(".git") in (URL, "git@github.com:"+REPO), "origin 与项目地址不一致")
    with tempfile.TemporaryDirectory(prefix="ledger-release-") as temp:
        tmp = Path(temp)
        if args.verify_only:
            complete(tmp,version,True)
            return
        require(git("branch","--show-current") == "main" and not git("status","--porcelain"), "请先将新版源码提交到本地 main，保持工作区干净")
        fetch_main()
        if not remote_tag(tag):
            git("merge-base","--is-ancestor","origin/main","HEAD")
            require(not (args.notes and args.notes_file), "更新说明只需提供一种")
            notes = args.notes_file.read_text("utf-8-sig") if args.notes_file else args.notes
            require(notes and notes.strip(), "首次发布需提供 --notes 或 --notes-file")
            stage = tmp/"source"
            commit = prepare(stage,version,notes)
            if args.dry_run:
                print("演练通过，未推送分支、标签或 Release。")
                return
            git("tag",tag,commit,cwd=stage)
            require(output("gh","api",f"repos/{REPO}","--jq",".permissions.push") == "true", "GitHub 账号缺少推送权限")
            git("push","--atomic",URL,"HEAD:refs/heads/main","refs/tags/"+tag,cwd=stage)
        elif args.dry_run:
            raise SystemExit("该版本已存在，请使用 --verify-only")
        complete(tmp,version,False)
        git("merge","--ff-only","origin/main")
        git("fetch",URL,"refs/tags/"+tag+":refs/tags/"+tag)


if __name__ == "__main__":
    main()
