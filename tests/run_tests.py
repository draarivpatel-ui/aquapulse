#!/usr/bin/env python3
"""Deterministic AquaPulse test runner.

Runs static integrity checks in Python, deterministic model tests in macOS
JavaScriptCore, and a local headless-browser smoke test when Chrome is present.
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import re
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
JSC = Path('/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc')
CHROME_DEFAULT = Path('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')

TESTS = []


def test(name):
    def decorator(fn):
        TESTS.append((name, fn))
        return fn
    return decorator


def read(relative: str) -> str:
    return (ROOT / relative).read_text(encoding='utf-8')


def repo_files():
    return [
        path for path in ROOT.rglob('*')
        if path.is_file() and '.git' not in path.parts and not path.name.startswith('.DS_Store')
    ]


@test('required-files-present')
def required_files_present():
    required = [
        'index.html', 'styles.css', 'model.js', 'app.js', 'sw.js',
        'manifest.webmanifest', 'favicon.svg', 'README.md', '.gitignore',
        'LICENSE', 'SLINGSHOT_1MIN_VIDEO_SCRIPT.md', 'SUBMISSION_PACK.md',
        'tests/run_tests.py', 'tests/jsc_model_tests.js'
    ]
    missing = [name for name in required if not (ROOT / name).is_file()]
    assert not missing, 'missing files: ' + ', '.join(missing)


@test('runtime-asset-references-local-only')
def runtime_asset_references_local_only():
    html = read('index.html')
    refs = re.findall(r'\b(?:src|href)=["\']([^"\']+)["\']', html)
    bad = [ref for ref in refs if not (ref.startswith('./') or ref.startswith('#'))]
    assert not bad, 'nonlocal or absolute references: ' + ', '.join(bad)
    combined = '\n'.join(read(name) for name in ['app.js', 'model.js', 'styles.css', 'sw.js', 'manifest.webmanifest'])
    assert 'https://' not in combined and 'http://' not in combined, 'runtime asset contains an external URL'


@test('content-security-policy-offline')
def content_security_policy_offline():
    html = read('index.html')
    assert 'Content-Security-Policy' in html, 'CSP missing'
    assert "connect-src 'none'" in html, 'CSP should disable network connections'
    assert "object-src 'none'" in html, 'CSP should disable objects'
    assert "base-uri 'none'" in html, 'CSP should disable base URI changes'


@test('hero-and-judge-demo-above-fold')
def hero_and_judge_demo_above_fold():
    html = read('index.html')
    hero_start = html.index('<section class="hero"')
    hero_end = html.index('</section>', hero_start)
    hero = html[hero_start:hero_end]
    assert 'Start 30-second Judge Demo' in hero, 'judge demo button is not in hero'
    assert 'Every storm turns roofs' in hero, 'problem framing is not in hero'
    assert 'proof-card' in hero, 'proof card is not in hero'
    assert hero_start < html.index('class="problem-strip"'), 'hero should precede supporting details'


@test('proof-card-structure-complete')
def proof_card_structure_complete():
    html = read('index.html')
    for token in ['proof-runoff', 'proof-tss', 'proof-mp', 'proof-cost', 'proof-code', 'Live proof card']:
        assert token in html, token + ' missing'


@test('deferred-local-scripts-in-order')
def deferred_local_scripts_in_order():
    html = read('index.html')
    model_pos = html.index('<script src="./model.js" defer>')
    app_pos = html.index('<script src="./app.js" defer>')
    assert model_pos < app_pos, 'model must load before app'


@test('service-worker-cache-complete')
def service_worker_cache_complete():
    sw = read('sw.js')
    assets = re.findall(r'["\'](\./[^"\']*)["\']', sw)
    expected = {'./', './index.html', './styles.css', './model.js', './app.js', './favicon.svg', './manifest.webmanifest'}
    assert expected.issubset(set(assets)), 'cache list incomplete: ' + repr(assets)
    for asset in expected:
        if asset == './':
            continue
        assert (ROOT / asset[2:]).is_file(), 'cached asset missing: ' + asset
    assert 'caches.open' in sw and 'fetch' in sw, 'service worker does not implement offline fetch'


@test('manifest-offline-metadata')
def manifest_offline_metadata():
    data = json.loads(read('manifest.webmanifest'))
    assert data['name'] == 'AquaPulse', 'manifest name'
    assert data['start_url'] == './index.html', 'manifest start URL'
    assert data['display'] == 'standalone', 'manifest display'
    assert data['icons'][0]['src'] == './favicon.svg', 'manifest icon'


@test('accessibility-hooks-present')
def accessibility_hooks_present():
    html = read('index.html')
    for token in ['class="skip"', 'aria-live="polite"', 'role="status"', '<label for="scenario"', '<th scope="col">', 'aria-label="Synthetic catchment placement map"']:
        assert token in html, token + ' missing'


@test('demo-timing-configured')
def demo_timing_configured():
    app = read('app.js')
    assert 'const DEMO_SECONDS = 30;' in app, 'demo length is not 30 seconds'
    assert 'const DEMO_STEP_SECONDS = 5;' in app, 'demo step length mismatch'
    assert app.count("'Step ") >= 6, 'fewer than six guided demo messages'
    assert 'setInterval(updateDemoClock, 100)' in app, 'demo clock missing'


@test('planner-controls-complete')
def planner_controls_complete():
    html = read('index.html')
    for control_id in ['scenario', 'area', 'rain', 'roof', 'pavement', 'landscape', 'soil', 'slope', 'maintenance']:
        assert f'id="{control_id}"' in html, control_id + ' control missing'
    for portfolio in ['empty', 'upstream', 'downstream', 'demo']:
        assert f'data-portfolio="{portfolio}"' in html, portfolio + ' portfolio button missing'


@test('placement-sites-defined')
def placement_sites_defined():
    model = read('model.js')
    ids = re.findall(r"id: '([a-zA-Z]+)'", model)
    expected = ['roofCourt', 'northCurb', 'southCurb', 'parkingLow', 'alleyCut', 'lawnInlet', 'outfallBench']
    for site_id in expected:
        assert site_id in ids, site_id + ' missing from model'
    assert model.count('terminal: true') == 1, 'exactly one terminal site expected'
    assert model.count('terminal: false') == 6, 'six distributed sites expected'


@test('map-and-table-integration')
def map_and_table_integration():
    html = read('index.html')
    app = read('app.js')
    assert 'id="map-canvas"' in html, 'map canvas missing'
    assert 'id="site-table-body"' in html, 'site table missing'
    assert 'renderMapButtons' in app and 'renderSiteTableStructure' in app, 'renderers missing'
    assert 'cycleSite' in app and 'setSiteType' in app, 'placement interaction missing'


@test('export-actions-present')
def export_actions_present():
    html = read('index.html')
    app = read('app.js')
    for control_id in ['copy-summary', 'download-json', 'print-brief', 'json-preview']:
        assert f'id="{control_id}"' in html, control_id + ' missing'
    assert 'deterministicProofCode' in app, 'deterministic JSON proof key missing'
    assert 'Blob' in app and 'download' in app, 'local download implementation missing'


@test('model-assumptions-disclosed')
def model_assumptions_disclosed():
    html = read('index.html')
    for phrase in ['six-bin storm ladder', 'seven-hour event', 'Filtered liters are treatment throughput', 'not a substitute']:
        assert phrase in html, phrase + ' missing from assumptions'


@test('readme-complete')
def readme_complete():
    text = read('README.md')
    for phrase in ['no build step', 'python3 tests/run_tests.py', 'Start 30-second Judge Demo', 'cost per liter', 'not a substitute']:
        assert phrase in text, phrase + ' missing from README'


@test('submission-pack-complete')
def submission_pack_complete():
    text = read('SUBMISSION_PACK.md')
    for phrase in ['February 5, 2027', '$10,000', '90-day solo pilot plan', 'Total | $10,000', 'Measurement framework', 'Submission checklist']:
        assert phrase in text, phrase + ' missing from submission pack'


@test('video-script-plain-ascii')
def video_script_plain_ascii():
    data = (ROOT / 'SLINGSHOT_1MIN_VIDEO_SCRIPT.md').read_bytes()
    try:
        data.decode('ascii')
    except UnicodeDecodeError as exc:
        raise AssertionError('script contains non-ASCII byte at offset ' + str(exc.start))


@test('video-script-length-and-structure')
def video_script_length_and_structure():
    text = read('SLINGSHOT_1MIN_VIDEO_SCRIPT.md')
    match = re.search(r'## Spoken script\s+(.+?)\s+## Simple shot plan', text, re.S)
    assert match, 'spoken script section missing'
    spoken = match.group(1).strip()
    words = spoken.split()
    assert 130 <= len(words) <= 150, 'spoken script should be 130-150 words, got ' + str(len(words))
    assert "Hi, I'm Aariv." in spoken, 'opening missing'
    assert 'Join me:' in spoken, 'call to action missing'
    assert '0:00 to 0:08' in text and '0:42 to 0:58' in text, 'timing cues missing'


@test('video-script-has-no-special-dashes-or-pictures')
def video_script_has_no_special_dashes_or_pictures():
    text = read('SLINGSHOT_1MIN_VIDEO_SCRIPT.md')
    forbidden_chars = ['\u2013', '\u2014', '\u2018', '\u2019', '\u201c', '\u201d']
    for char in forbidden_chars:
        assert char not in text, 'forbidden typographic character present'
    assert all(ord(char) < 128 for char in text), 'non-ASCII pictograph or symbol present'


@test('gitignore-protects-local-files')
def gitignore_protects_local_files():
    text = read('.gitignore')
    for entry in ['.DS_Store', '.env', '*.key', '*.pem', '__pycache__/']:
        assert entry in text, entry + ' missing from .gitignore'


@test('license-present')
def license_present():
    text = read('LICENSE')
    assert 'MIT License' in text, 'MIT license missing'
    assert 'AquaPulse contributors' in text, 'neutral contributor copyright missing'


@test('no-personal-paths-in-repo')
def no_personal_paths_in_repo():
    needle = '/' + 'Users' + '/'
    hits = []
    for path in repo_files():
        try:
            text = path.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            continue
        if needle in text:
            hits.append(str(path.relative_to(ROOT)))
    assert not hits, 'personal absolute paths found: ' + ', '.join(hits)


@test('no-secret-material-in-repo')
def no_secret_material_in_repo():
    patterns = [
        re.compile(r'-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----'),
        re.compile(r'(?i)\b(?:api[_-]?key|secret|password|token)\b\s*[:=]\s*["\'][A-Za-z0-9_./+=-]{12,}["\']'),
        re.compile(r'\bAKIA[0-9A-Z]{16}\b'),
        re.compile(r'\bghp_[A-Za-z0-9]{20,}\b')
    ]
    hits = []
    for path in repo_files():
        try:
            text = path.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            continue
        if any(pattern.search(text) for pattern in patterns):
            hits.append(str(path.relative_to(ROOT)))
    assert not hits, 'secret-like material found: ' + ', '.join(hits)


@test('no-institution-or-currency-network-terms')
def no_institution_or_currency_network_terms():
    institution = 'sch' + 'ool'
    currency = 'cryp' + 'to'
    extra = ['bit' + 'coin', 'block' + 'chain', 'non-' + 'fun' + 'gible']
    hits = []
    for path in repo_files():
        try:
            text = path.read_text(encoding='utf-8').lower()
        except UnicodeDecodeError:
            continue
        for needle in [institution, currency] + extra:
            if needle in text:
                hits.append(str(path.relative_to(ROOT)) + ':' + needle)
    assert not hits, 'prohibited terms found: ' + ', '.join(hits)


@test('no-todo-or-fixme-markers')
def no_todo_or_fixme_markers():
    hits = []
    for path in repo_files():
        try:
            text = path.read_text(encoding='utf-8')
        except UnicodeDecodeError:
            continue
        marker_pattern = re.compile(r'\b(?:' + 'TO' + 'DO' + '|' + 'FIX' + 'ME' + r')\b')
        if marker_pattern.search(text):
            hits.append(str(path.relative_to(ROOT)))
    assert not hits, 'unfinished markers found: ' + ', '.join(hits)


@test('no-external-runtime-dependencies')
def no_external_runtime_dependencies():
    assert not (ROOT / 'package.json').exists(), 'package.json should not be needed'
    assert not (ROOT / 'node_modules').exists(), 'node_modules should not exist'
    runtime = '\n'.join(read(name) for name in ['model.js', 'app.js'])
    assert 'require(' not in runtime, 'CommonJS runtime dependency found'
    assert 'from \'http' not in runtime and 'from "http' not in runtime, 'module URL dependency found'


@test('offline-first-language-consistent')
def offline_first_language_consistent():
    html = read('index.html')
    app = read('app.js')
    readme = read('README.md')
    assert 'Offline first' in html, 'offline badge missing'
    assert 'serviceWorker' in app, 'service worker registration missing'
    assert 'offline-first' in readme.lower(), 'README does not describe offline-first behavior'


@test('print-support-present')
def print_support_present():
    css = read('styles.css')
    html = read('index.html')
    assert '@media print' in css, 'print styles missing'
    assert 'print-brief' in html, 'print button missing'


@test('mobile-grid-tracks-cannot-clip-content')
def mobile_grid_tracks_cannot_clip_content():
    css = read('styles.css')
    assert re.search(r'\.hero-copy,\s*\.proof-card,\s*\.panel\s*\{\s*min-width:\s*0;', css), 'grid items do not release their automatic minimum width'
    tablet = re.search(r'@media \(max-width: 1120px\) \{(.*?)\n\}', css, re.S)
    mobile = re.search(r'@media \(max-width: 780px\) \{(.*?)\n\}', css, re.S)
    assert tablet, '1120px media block missing'
    assert mobile, '780px media block missing'
    assert 'grid-template-columns: minmax(0, 1fr);' in tablet.group(1), 'tablet single-column grid can still force overflow'
    assert 'grid-template-columns: minmax(0, 1fr);' in mobile.group(1), 'mobile single-column grid can still force overflow'
    map_rule = re.search(r'\.map-canvas \{(.*?)\n  \}', mobile.group(1), re.S)
    assert map_rule, 'mobile map sizing rule missing'
    assert 'aspect-ratio: auto;' in map_rule.group(1), 'mobile map aspect ratio can force a 512px width'
    assert re.search(r'\.site-node \{(.*?)\n  \}', mobile.group(1), re.S) and 'width: 2.75rem;' in re.search(r'\.site-node \{(.*?)\n  \}', mobile.group(1), re.S).group(1), 'mobile map nodes are not compact enough to avoid overlap'
    assert re.search(r'\.node-name,\s*\.node-footprint \{\s*display:\s*none;', mobile.group(1), re.S), 'mobile map labels must yield to the accessible table below'


@test('proof-json-has-no-wall-clock')
def proof_json_has_no_wall_clock():
    app = read('app.js')
    section = re.search(r'function proofSummary\(result\) \{(.*?)\n  \}', app, re.S)
    assert section, 'proofSummary missing'
    assert 'Date' not in section.group(1) and 'performance.now' not in section.group(1), 'proof summary includes wall-clock data'


class QuietRequestHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        del format, args


def chrome_path():
    path = Path(os.environ.get('CHROME_PATH', str(CHROME_DEFAULT)))
    if not path.is_file():
        raise AssertionError('Chrome not found for browser smoke test')
    return path


def dump_local_dom(page: str, virtual_time_ms: int, timeout: int = 30) -> str:
    chrome = chrome_path()
    handler = functools.partial(QuietRequestHandler, directory=str(ROOT))
    with socketserver.TCPServer(('127.0.0.1', 0), handler) as server:
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory(prefix='aquapulse-chrome-') as profile:
                command = [
                    str(chrome), '--headless=new', '--disable-gpu', '--no-first-run',
                    '--no-default-browser-check', '--disable-dev-shm-usage',
                    '--user-data-dir=' + profile, '--virtual-time-budget=' + str(virtual_time_ms),
                    '--dump-dom', f'http://127.0.0.1:{port}/{page}'
                ]
                proc = subprocess.run(command, capture_output=True, text=True, timeout=timeout)
        finally:
            server.shutdown()
            thread.join(timeout=3)

    assert proc.returncode == 0, 'Chrome exited with ' + str(proc.returncode)
    return proc.stdout


@test('browser-smoke-render')
def browser_smoke_render():
    dom = dump_local_dom('index.html', 2000)
    assert 'AquaPulseModel did not load' not in dom, 'model failed in browser'
    assert dom.count('data-site-select=') == 7, 'expected 7 site selectors, got ' + str(dom.count('data-site-select='))
    assert dom.count('class="site-node') == 7, 'expected 7 map nodes, got ' + str(dom.count('class="site-node'))
    assert 'id="proof-code">AP-' in dom and 'id="proof-code">AP-0000000' not in dom, 'proof code did not render'
    assert 'id="before-runoff">2.96 million L' in dom, 'expected deterministic before-runoff render'
    assert 'deterministicProofCode' in dom, 'JSON proof preview did not render'


@test('browser-smoke-judge-demo')
def browser_smoke_judge_demo():
    html = read('index.html')
    harness_html = ROOT / '.demo-smoke.tmp.html'
    harness_js = ROOT / '.demo-smoke.js'
    html = html.replace('</body>', '<script src="./.demo-smoke.js" defer></script>\n</body>')
    harness_html.write_text(html, encoding='utf-8')
    harness_js.write_text('window.addEventListener("load",function(){document.getElementById("judge-demo").click();});\n', encoding='utf-8')
    try:
        dom = dump_local_dom('.demo-smoke.tmp.html', 31000, timeout=35)
    finally:
        harness_html.unlink(missing_ok=True)
        harness_js.unlink(missing_ok=True)
    assert 'Judge demo complete' in dom, 'judge demo did not finish'
    assert 'Replay 30-second Judge Demo' in dom, 'replay state missing'
    assert 'AP-087BT4S' in dom, 'deterministic demo proof code missing'
    assert 'id="demo-countdown">Done' in dom, 'demo countdown did not finish'


@test('browser-smoke-placement-and-input-interaction')
def browser_smoke_placement_and_input_interaction():
    html = read('index.html')
    harness_html = ROOT / '.interaction-smoke.tmp.html'
    harness_js = ROOT / '.interaction-smoke.js'
    html = html.replace('</body>', '<script src="./.interaction-smoke.js" defer></script>\n</body>')
    harness_html.write_text(html, encoding='utf-8')
    harness_js.write_text('window.addEventListener("load",function(){\n  var button=document.querySelector("[data-site=roofCourt]");\n  button.click();\n  var area=document.getElementById("area");\n  area.value="6000";\n  area.dispatchEvent(new Event("input"));\n});\n', encoding='utf-8')
    try:
        dom = dump_local_dom('.interaction-smoke.tmp.html', 2000)
    finally:
        harness_html.unlink(missing_ok=True)
        harness_js.unlink(missing_ok=True)
    assert 'Roof leader court, Tree trench' in dom, 'map click did not cycle placement'
    assert '6,000 m2' in dom, 'area input did not update output'
    assert 'AP-08ON4LJ' in dom, 'interactive deterministic proof regression missing'


def run_python_tests():
    passed = 0
    failed = 0
    failures = []
    for name, fn in TESTS:
        try:
            fn()
            passed += 1
            print('PASS ' + name)
        except Exception as exc:  # noqa: BLE001 - test runner should record every failure
            failed += 1
            failures.append((name, str(exc)))
            print('FAIL ' + name + ' :: ' + str(exc))
    return passed, failed, failures


def run_jsc_tests():
    if not JSC.is_file():
        print('FAIL jsc-model-suite :: JavaScriptCore executable missing')
        return 0, 1, [('jsc-model-suite', 'JavaScriptCore executable missing')]
    command = [str(JSC), str(ROOT / 'model.js'), str(ROOT / 'tests' / 'jsc_model_tests.js')]
    proc = subprocess.run(command, capture_output=True, text=True, timeout=20)
    output = proc.stdout + proc.stderr
    for line in output.splitlines():
        if line.startswith('JSCPASS ') or line.startswith('JSCFAIL ') or line.startswith('JSCSUMMARY'):
            print(line)
    passed = len(re.findall(r'^JSCPASS ', output, re.M))
    failed = len(re.findall(r'^JSCFAIL ', output, re.M))
    failures = []
    for line in output.splitlines():
        if line.startswith('JSCFAIL '):
            failures.append((line.split(' :: ', 1)[0].replace('JSCFAIL ', ''), line))
    if proc.returncode != 0 and failed == 0:
        failed = 1
        failures.append(('jsc-model-suite', 'JavaScriptCore exited with ' + str(proc.returncode)))
    if passed == 0 and proc.returncode == 0:
        failed += 1
        failures.append(('jsc-model-suite', 'JavaScriptCore produced no passing tests'))
    return passed, failed, failures


def main():
    python_passed, python_failed, python_failures = run_python_tests()
    jsc_passed, jsc_failed, jsc_failures = run_jsc_tests()
    passed = python_passed + jsc_passed
    failed = python_failed + jsc_failed
    print('STATIC_AND_BROWSER passed=' + str(python_passed) + ' failed=' + str(python_failed))
    print('MODEL_JSC passed=' + str(jsc_passed) + ' failed=' + str(jsc_failed))
    print('TOTAL passed=' + str(passed) + ' failed=' + str(failed))
    if failed:
        print('FAILING_TESTS')
        for name, message in python_failures + jsc_failures:
            print('- ' + name + ': ' + message)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
