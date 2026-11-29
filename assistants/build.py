#!/usr/bin/env python3
"""Build one immutable Assistant extension, optionally compiling its thin Java entry."""
import argparse
import hashlib
import io
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile


def archive(entries):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_STORED) as output:
        for name, data in sorted(entries.items()):
            item = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            item.external_attr = 0o100644 << 16
            output.writestr(item, data)
    return buffer.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", choices=("welcome-card", "getting-started", "onboarding-desk"))
    parser.add_argument("version")
    parser.add_argument("--api", type=Path, help="OC extension API v1 classifier JAR")
    parser.add_argument("--javac", default=shutil.which("javac"), help="Java 21 compiler")
    parser.add_argument("--format", choices=("zip", "jar"), default="zip",
                        help="Staged ZIP or self-contained JAR for signing")
    parser.add_argument("--out", required=True, type=Path, help="Output directory")
    args = parser.parse_args()
    directory = Path(__file__).resolve().parent / args.package / "releases" / args.version
    resources = directory / "resources"
    files = {file.relative_to(resources).as_posix(): file.read_bytes()
             for file in resources.rglob("*") if file.is_file()}
    if not files:
        parser.error("The package and version must have a resource directory")
    sources = sorted((directory / "java").rglob("*.java"))
    if args.format == "jar" and not sources:
        parser.error("Self-contained JARs require a Java Handler")
    if sources:
        if args.api is None or not args.api.is_file() or args.javac is None:
            parser.error("Java packages require --api and a Java 21 compiler")
        with tempfile.TemporaryDirectory() as output:
            classes = Path(output)
            subprocess.run([args.javac, "--release", "21", "-encoding", "UTF-8", "-g:none",
                            "-classpath", str(args.api), "-d", output, *map(str, sources)], check=True)
            compiled = {file.relative_to(classes).as_posix(): file.read_bytes()
                        for file in classes.rglob("*.class")}
        if args.format == "jar":
            files.update(compiled)
            files["META-INF/MANIFEST.MF"] = b"Manifest-Version: 1.0\r\n\r\n"
        else:
            files["handler.jar"] = archive(compiled)
    result = archive(files)
    digest = hashlib.sha256(result).hexdigest()
    args.out.mkdir(parents=True, exist_ok=True)
    destination = args.out / (f"{args.package}-{directory.name}.jar" if args.format == "jar" else digest + ".zip")
    if args.format == "jar" or not destination.exists():
        with tempfile.NamedTemporaryFile(dir=args.out, delete=False) as staged:
            staged.write(result)
        Path(staged.name).replace(destination)
    print(destination if args.format == "jar" else digest)


if __name__ == "__main__":
    main()
