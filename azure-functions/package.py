from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import tempfile
import zipfile
from pathlib import Path


PROJECT_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = PROJECT_DIR / "dist"
PACKAGE_PATH = OUTPUT_DIR / "vizzion-functions-linux.zip"
TARGET = "x86_64-unknown-linux-gnu"


def find_deno() -> str:
    configured = os.environ.get("DENO_BIN")
    if configured:
        candidate = shutil.which(configured) or configured
        if Path(candidate).is_file():
            return candidate
        raise FileNotFoundError(f"DENO_BIN does not point to a Deno executable: {configured}")

    on_path = shutil.which("deno")
    if on_path:
        return on_path

    local_app_data = os.environ.get("LOCALAPPDATA")
    if local_app_data:
        winget_packages = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        candidates = sorted(winget_packages.glob("DenoLand.Deno_*/deno.exe"))
        if candidates:
            return str(candidates[-1])

    raise FileNotFoundError("Deno was not found. Add it to PATH or set DENO_BIN to its executable path.")


def run_deno(deno: str, *arguments: str) -> None:
    subprocess.run([deno, *arguments], cwd=PROJECT_DIR, check=True)


def add_file(
    archive: zipfile.ZipFile,
    source: Path,
    archive_name: str,
    permissions: int,
) -> None:
    info = zipfile.ZipInfo(archive_name)
    info.create_system = 3
    info.external_attr = (stat.S_IFREG | permissions) << 16
    info.compress_type = zipfile.ZIP_DEFLATED

    with source.open("rb") as source_file, archive.open(info, "w", force_zip64=True) as entry:
        shutil.copyfileobj(source_file, entry, length=1024 * 1024)


def verify_package(package_path: Path) -> None:
    expected_files = {"host.json", "handler", "vizzion-api/function.json"}
    with zipfile.ZipFile(package_path) as archive:
        if set(archive.namelist()) != expected_files:
            raise RuntimeError("The package does not contain exactly the expected smoke-test files.")

        executable = archive.getinfo("handler")
        mode = (executable.external_attr >> 16) & 0o777
        if executable.create_system != 3 or mode != 0o755:
            raise RuntimeError("The Linux handler executable bit was not preserved in the ZIP.")

        host_config = json.loads(archive.read("host.json"))
        executable_path = host_config["customHandler"]["description"]["defaultExecutablePath"]
        if executable_path != "./handler":
            raise RuntimeError("The packaged host.json does not point to the compiled Linux handler.")


def main() -> None:
    deno = find_deno()
    version = subprocess.run(
        [deno, "--version"],
        cwd=PROJECT_DIR,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.splitlines()[0]
    print(f"Building Linux x64 package with {version}")

    run_deno(deno, "check", "--no-config", "--no-npm", "handler.ts")
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    temporary_package = OUTPUT_DIR / ".vizzion-functions-linux.zip.tmp"
    try:
        with tempfile.TemporaryDirectory(prefix="vizzion-functions-") as temporary_directory:
            handler = Path(temporary_directory) / "handler"
            run_deno(
                deno,
                "compile",
                "--no-config",
                "--no-npm",
                "--no-check",
                "--target",
                TARGET,
                "--allow-net",
                "--allow-env",
                "--output",
                str(handler),
                "handler.ts",
            )

            with handler.open("rb") as compiled_handler:
                if compiled_handler.read(4) != b"\x7fELF":
                    raise RuntimeError("Deno did not produce a Linux ELF executable.")

            host_config = json.loads((PROJECT_DIR / "host.json").read_text(encoding="utf-8"))
            host_config["customHandler"]["description"]["defaultExecutablePath"] = "./handler"
            host_config["customHandler"]["description"].pop("arguments", None)
            host_json = (json.dumps(host_config, indent=2) + "\n").encode("utf-8")

            with zipfile.ZipFile(
                temporary_package,
                "w",
                compression=zipfile.ZIP_DEFLATED,
                compresslevel=6,
            ) as archive:
                host_info = zipfile.ZipInfo("host.json")
                host_info.create_system = 3
                host_info.external_attr = (stat.S_IFREG | 0o644) << 16
                host_info.compress_type = zipfile.ZIP_DEFLATED
                archive.writestr(host_info, host_json)
                add_file(archive, handler, "handler", 0o755)
                add_file(
                    archive,
                    PROJECT_DIR / "vizzion-api" / "function.json",
                    "vizzion-api/function.json",
                    0o644,
                )

        verify_package(temporary_package)
        os.replace(temporary_package, PACKAGE_PATH)
    finally:
        if temporary_package.exists():
            temporary_package.unlink()

    print(f"Package created: {PACKAGE_PATH}")
    print(f"ZIP size: {PACKAGE_PATH.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
