"""Cross-check the P13.3.2 planning snapshot. No services or device required."""
import re
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def read(name):
    return (HERE / name).read_text(encoding="utf-8")


def rows(doc, first):
    for line in doc.splitlines():
        if line.startswith("| ") and line.endswith(" |"):
            fields = line[2:-2].split(" | ")
            if re.fullmatch(first, fields[0]):
                require(all(fields), line)
                yield fields


def expand(span):
    start, _, end = span.partition("-")
    end = end or start
    require(re.fullmatch(r"[A-D]\d{3}", start) and start[0] == end[0] and start <= end, span)
    return [f"{start[0]}{n:03}" for n in range(int(start[1:]), int(end[1:]) + 1)]


def check_registry(reg, diag):
    items = {}
    states = Counter()
    opened = set()
    for fields in rows(reg.split("## Прослеживаемость")[0], r"(?:KP-132-\d\d|[A-Z]+)"):
        if fields[0] == "ID":
            continue
        key, priority, category, state, source, fact, test, task, status = fields
        require(key not in items and priority in {"P0", "P1", "P2", "P3"}, key)
        require("](" in source and status == ("BLOCKED" if state == "B" else "NOT RUN"), key)
        items[key] = task
        states[state] += 1
        if state != "R":
            opened.add(key)
    require(states == Counter(R=33, B=18, O=13, F=2, E=2), states)
    require({f"KP-132-{i:02}" for i in range(1, 21)} <= items.keys(), "KP")
    ids = [r[0] for r in rows(diag.split("## Открытые проверки")[1], r"[A-Z0-9-]+")
           if r[0] != "ID"]
    require(Counter(ids) == Counter(opened), "diagnostic coverage")
    old = list(rows(read("P13_2_REQUIREMENTS_MATRIX.md"), r"\d+\.\d+"))
    matrix = list(rows(reg, r"\[\d+\.\d+\].*"))
    require(len(old) == len(matrix) == 65, "matrix count")
    for previous, current in zip(old, matrix):
        require(current[0].startswith(f"[{previous[0]}]") and previous[1:3] == current[1:3], previous[0])
        if current[3] != "архив":
            require(set(current[3].split(", ")) <= items.keys(), current[0])
    qa = list(rows(reg, r"A\d+–A\d+"))
    require(len(qa) == 3, "QA groups")
    for name, refs in qa:
        require(len(refs.split(", ")) == 10 and set(refs.split(", ")) <= items.keys(), name)
    print("Registry: 68 IDs, 35 diagnostics, 65 legacy rows, 30 QA links")
    return items


def check_actions(doc):
    scenes, actions, roles, steps = set(), set(), Counter(), Counter()
    for key, codes, title, handler, api, effects, test in rows(doc, r"[A-D]\d{3}"):
        require(key not in scenes and len(set(codes)) == len(codes), key)
        scenes.add(key)
        name, file, line = re.fullmatch(r"\[(.*?)\]\((.*?)#L(\d+)\)", handler).groups()
        require(name.split(".")[-1] in read(file).splitlines()[int(line) - 1], key)
        roles.update(codes)
        for n, effect in enumerate(effects.split("<br>"), 1):
            action = f"{key}.{n:02}"
            require(effect.startswith(action + " ") and "→" in effect, effect)
            steps.update(codes)
            actions.add(action)
    require(len(scenes) == 164 and len(actions) == 632, "unique coverage")
    require(set(map(int, re.findall(r"\| S(\d\d) ", doc))) == set(range(1, 30)), "S01-S29")
    stated = {r: (int(s), int(a), int(c)) for r, _, s, a, c in rows(doc, r"[A-Z]")}
    require(stated == {r: (v, steps[r], v) for r, v in roles.items()}, "role counts")
    require(sum(roles.values()) == 260 and sum(steps.values()) == 924, "role totals")
    print("Map: 29 roots, 164 handlers, 632 actions, 260 role scenarios, 924 role actions")
    return scenes


def check_queue(queue, items, scenes):
    done = {"2.02", "2.04"}
    assigned, covered = {}, []
    for key, priority, deps, owner, ids, scope, outcome in rows(queue, r"3\.\d\d"):
        require(key not in done and set(deps.split(", ")) <= done, f"dependency: {key}")
        done.add(key)
        for item in ids.split(", "):
            require(item not in assigned, item)
            assigned[item] = key
        if scope != "—":
            for span in scope.split():
                covered.extend(expand(span))
    require(done == {"2.02", "2.04"} | {f"3.{n:02}" for n in range(1, 26)}, "queue")
    require(assigned == items, "unassigned or moved ID")
    require(Counter(covered) == Counter(scenes), Counter(covered) - Counter(scenes) or scenes - set(covered))
    e2e = list(rows(queue, r"E\d\d"))
    require([r[0] for r in e2e] == [f"E{i:02}" for i in range(1, 11)], "E2E")
    for key, path, outcome in e2e:
        require(set(path.split()) <= scenes, key)
    print("Queue: 25 tasks in dependency order, 10 journeys, no duplicate or missing assignments")


def check_device_tests(diag):
    base = ROOT / "android/app/src/androidTest/java/ru/krapiva/app"
    suite = set(re.findall(r"(\w+)::class", (base / "P3AcceptanceSuite.kt").read_text()))
    methods = {f"{p.stem}#{m}" for p in base.rglob("*.kt")
               for m in re.findall(r"@Test\b\s*fun (\w+)", p.read_text())}
    p3 = {m for m in methods if m.split("#")[0] in suite}
    skipped = {r[1] for r in rows(diag, r"SKIP\.\d")}
    require(len(methods) == 90 and len(p3) == 34, "refresh test inventory")
    require(len(skipped) == 6 and skipped <= p3, skipped - p3)
    friends = read("../../tools/p13-3-2/ui/FriendsEvidenceTest.kt")
    require(set(re.findall(r"@Test\b\s*fun (\w+)", friends)) == {"journey", "afterRestart"}, "Friends")
    print("Device inventory: P3 34 (6 skip targets), 56 outside P3, 2 additional Friends methods")


if __name__ == "__main__":
    reg, diag, actions, queue = [read(f"P1332_{part}.md") for part in
                                 ("REGISTER", "DIAGNOSTICS", "ACTIONS", "QUEUE")]
    for doc in (reg, diag, actions, queue):
        for url in re.findall(r"\]\(([^)]+)\)", doc):
            if not url.startswith("https://"):
                require((HERE / url.split("#")[0]).is_file(), url)
    check_queue(queue, check_registry(reg, diag), check_actions(actions))
    check_device_tests(diag)
