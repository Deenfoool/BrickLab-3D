"""Inventory the exact pinned Shadow source and optional flattened builder data.
Read-only; never regenerates the BrickLab catalog or modifies the checkout.
"""
import argparse
from collections import Counter, defaultdict
import importlib.util
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
PIN = 'f2fb70c55521e0dfdf2af4d26a87167d4d0d9eec'
COMMANDS = {'SNAP_CYL', 'SNAP_CLP', 'SNAP_FGR', 'SNAP_GEN', 'SNAP_INCL', 'SNAP_CLEAR'}
META = re.compile(r'^\s*0\s+!LDCAD\s+(SNAP_\S+)(.*)$', re.I)
FIELDS = re.compile(r'\[([^=\[\]]+)=([^\[\]]*)\]')

def audit_source(root):
    git = lambda *args: subprocess.check_output(['git', '-C', str(root), *args])
    head = git('rev-parse', 'HEAD').decode().strip()
    if head != PIN:
        raise ValueError(f'Expected pinned Shadow {PIN}, got {head}')
    if git('status', '--porcelain', '--untracked-files=no'):
        raise ValueError('Shadow checkout has tracked modifications')
    paths = [p for p in git('ls-files', '-z').decode().split('\0') if p.lower().endswith('.dat')]
    counts, fields, shapes = Counter(), defaultdict(Counter), Counter()
    problems, unhandled, includes = [], [], []
    for path in paths:
        for i, line in enumerate((root / path).read_text(encoding='utf-8-sig', errors='replace').splitlines(), 1):
            match = META.match(line)
            if not match:
                continue
            command, tail = match.group(1).upper(), match.group(2)
            counts[command] += 1
            if command not in COMMANDS:
                unhandled.append([path, i, command])
            values = FIELDS.findall(tail)
            names = [name.strip() for name, _ in values]
            fields[command].update(names)
            if len(names) != len(set(names)) or '[' in FIELDS.sub('', tail) or ']' in FIELDS.sub('', tail):
                problems.append([path, i, 'duplicate-or-malformed-field'])
            for name, value in values:
                if name == 'secs':
                    shapes.update(value.split()[::3])
                if command == 'SNAP_INCL' and name in {'ref', 'file'}:
                    includes.append([path, i, value])
    return {'commit': head, 'files': len(paths), 'commands': counts, 'fields': fields,
            'section_tokens': shapes, 'malformed': problems, 'unknown_commands': unhandled, 'includes': includes}

def audit_normalized(path):
    spec = importlib.util.spec_from_file_location('builder', ROOT / 'scripts/build-snap-profiles.py')
    builder = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(builder)
    data = json.loads(path.read_text())
    index = json.loads((ROOT / 'catalog/parts-library.json').read_text())
    cylinders = data['cylinders']
    mapping = data['parts']
    invalid_refs, unsupported, missing = [], [], []
    shapes, outcomes = Counter(), Counter()
    for name, refs in mapping.items():
        for ref in refs:
            if not isinstance(ref, int) or not 0 <= ref < len(cylinders):
                invalid_refs.append([name, ref])
    for section in index['sections']:
        for design, _, title, *_ in section['parts']:
            refs = mapping.get(design + '.dat', [])
            if not refs:
                missing.append(design)
            for i in refs:
                if not isinstance(i, int) or not 0 <= i < len(cylinders):
                    continue
                cylinder = cylinders[i]
                shapes.update(s.get('shape', '?') for s in cylinder.get('secs', []))
                try:
                    role = builder.classify(cylinder, title)
                    result = builder.adapt(cylinder, title)
                except (KeyError, ValueError, TypeError, StopIteration, IndexError) as error:
                    unsupported.append([design, i, 'malformed', str(error)])
                    continue
                if result is None:
                    outcomes['rejected'] += 1
                    unsupported.append([design, i, 'unclassified' if role is None else 'invalid-axis', cylinder])
                else:
                    outcomes['accepted'] += 1
    return {'unique_cylinders': len(cylinders), 'mapped_files': len(mapping), 'invalid_refs': invalid_refs,
            'shapes': shapes, 'classification': outcomes, 'not_mapped': missing, 'unsupported': unsupported,
            'note': 'Pre-adaptation audit; generated geometry fallbacks, curated overrides and deduplication are separate.'}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('shadow', type=Path)
    parser.add_argument('--normalized', type=Path)
    args = parser.parse_args()
    report = {'source': audit_source(args.shadow)}
    if args.normalized:
        report['normalized'] = audit_normalized(args.normalized)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if report['source']['malformed'] or report.get('normalized', {}).get('invalid_refs'):
        raise SystemExit(1)

if __name__ == '__main__':
    main()
