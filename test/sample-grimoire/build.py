"""Compiles the sample grimoire into database.json, with a grimoire repo's own compiler.

    python build.py [REPO]              compile, and write database.json here
    python build.py [REPO] --check      compile, and fail if database.json here is out of date
    python build.py [REPO] --grim DIR   also make sample-grimoire.grim in DIR (a new folder)

REPO is the root of a grimoire repo that has the compiler: the private grimoire or the public
template. It defaults to the repo this folder sits in. The compiler only compiles the repo it is
in, so this copies the compiler, _defs.json and every category's _schema.json from REPO into a
scratch folder, puts the sample's pages over them, and compiles there. Nothing in REPO is
written, and the scratch folder is removed afterwards, even when compiling fails.
"""
import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATABASE = HERE / "database.json"
SKIP = {"build.py", "README.md", "database.json"}  # this folder's own files, not grimoire pages


def schema_files(repo):
    """Every _schema.json in the repo's category folders (none under _system or hidden folders)."""
    for path in sorted(repo.rglob("_schema.json")):
        parts = path.relative_to(repo).parts
        if not any(part.startswith(("_", ".")) for part in parts[:-1]) and "node_modules" not in parts:
            yield path


def sample_files():
    """The sample's pages, READMEs, pictures, chart and settings, relative to this folder."""
    for path in sorted(HERE.rglob("*")):
        relative = path.relative_to(HERE)
        if path.is_file() and not (len(relative.parts) == 1 and relative.name in SKIP) \
                and "__pycache__" not in relative.parts:
            yield relative


def copy(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def assemble(repo, scratch):
    """The scratch grimoire: the repo's machinery, then the sample's content."""
    shutil.copytree(repo / "_system" / "compiler", scratch / "_system" / "compiler",
                    ignore=shutil.ignore_patterns("__pycache__", "tests"))
    copy(repo / "_system" / "_defs.json", scratch / "_system" / "_defs.json")
    for schema in schema_files(repo):
        copy(schema, scratch / schema.relative_to(repo))
    for relative in sample_files():
        target = scratch / "_system" / "settings.json" if relative.as_posix() == "settings.json" \
            else scratch / relative
        copy(HERE / relative, target)
    if DATABASE.exists():  # the compiler leaves it alone when only the time would change
        copy(DATABASE, scratch / "_system" / "database.json")


def run(scratch, *arguments):
    command = [sys.executable, str(scratch / "_system" / "compiler" / arguments[0]), *arguments[1:]]
    return subprocess.run(command, cwd=scratch, capture_output=True, text=True, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="Compile the sample grimoire.")
    parser.add_argument("repo", nargs="?", type=Path, default=HERE.parents[3],
                        help="root of a grimoire repo with the compiler (default: this repo)")
    parser.add_argument("--check", action="store_true",
                        help="fail if database.json is out of date; write nothing")
    parser.add_argument("--grim", type=Path, metavar="DIR",
                        help="also make sample-grimoire.grim in DIR, which must not exist yet")
    options = parser.parse_args()
    repo = options.repo.resolve()
    if not (repo / "_system" / "compiler" / "compile.py").is_file():
        sys.exit(f"{repo} has no _system/compiler/compile.py: give the root of a grimoire repo.")
    if options.grim and options.grim.exists():
        sys.exit(f"{options.grim} already exists: give a new folder for the .grim.")

    with tempfile.TemporaryDirectory(prefix="sample-grimoire-") as name:
        scratch = Path(name)
        assemble(repo, scratch)
        result = run(scratch, "compile.py", "--links")
        print(result.stdout.strip())
        problems = result.returncode != 0 or "Warnings (" in result.stdout or "Errors (" in result.stdout
        if problems:
            print(result.stderr.strip(), file=sys.stderr)
            sys.exit("The sample has errors or warnings (above). database.json was not changed.")

        built = scratch / "_system" / "database.json"
        same = DATABASE.exists() and \
            {**json.loads(DATABASE.read_text(encoding="utf-8")), "generated_at": None} == \
            {**json.loads(built.read_text(encoding="utf-8")), "generated_at": None}
        if options.check:
            if not same:
                sys.exit("database.json is out of date with the sample's pages or the compiler: "
                         "run build.py without --check and commit the result.")
            print("database.json is up to date.")
        elif same:
            print("database.json was already up to date.")
        else:
            copy(built, DATABASE)
            print(f"Wrote {DATABASE.relative_to(HERE.parent).as_posix()}.")

        if options.grim:
            options.grim.mkdir(parents=True)
            result = run(scratch, "bundle.py", "--out", str(options.grim.resolve()))
            print(result.stdout.strip())
            if result.returncode != 0:
                print(result.stderr.strip(), file=sys.stderr)
                sys.exit("No .grim was made.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
