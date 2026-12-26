"""Debug only. The stand-in hub of the tap check: frozen answers for each scenario, and the list of what happened."""
import json, os, ssl, struct, subprocess, sys, time, zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

here = os.path.dirname(os.path.abspath(__file__))
certs, device = sys.argv[1], sys.argv[2]
kit = os.path.join(here, '..', '..', 'ios')
events = []
# What the devices are now: a test turns them on behind the notification's back.
devices = {'on': False}


def png(w, h):
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    rows = b''.join(b'\0' + bytes([90, 110, 130]) * w for _ in range(h))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


LABELS = [('correct', 'person', 'Person'), ('dog', 'dog', 'Dog'), ('cat', 'cat', 'Cat'), ('car', 'car', 'Car'), ('truck', 'truck', 'Truck'),
          ('bike', 'bicycle', 'Bicycle'), ('package', 'package', 'Package'), ('horse', 'horse', 'Horse'), ('wrong', 'none', 'Nothing')]


def label(id, cls, text):
    extra = {'current': True} if id == 'correct' else {'group': 'animal'} if id == 'horse' else {}
    return {'id': id, 'class': cls, 'text': text, **extra}


def review(path, labels):
    answers = [{'id': 'correct', 'text': 'Right'}, {'id': 'wrong', 'text': 'Not right'}]
    boxes = [{'id': f'b{i}', 'class': 'person', 'label': 'Person', 'score': .8, 'bbox': {'x': .05 + .23 * i, 'y': .2, 'w': .18, 'h': .6},
              'answers': answers, 'labels': [label(*l) for l in LABELS] if labels else []} for i in range(4)]
    return {'v': 1, 'deviceId': 7, 'frame': {'path': path + '/frame', 'width': 640, 'height': 360}, 'subjectBoxId': 'b0', 'boxes': boxes, 'zones': []}


def controls():
    value, action, words = ('on', 'switch.off', 'Turn off') if devices['on'] else ('off', 'switch.on', 'Turn on')
    return {'deviceId': 7, 'listedAt': time.time() * 1000, 'items': [
        {'kind': 'device', 'deviceId': 60 + i, 'name': f'Device {i:02}', 'family': 'switch', 'ik': 'power', 'state': {'known': True, 'value': value},
         'control': {'kind': 'toggle', 'actionId': action, 'label': words}, 'confirm': False, 'guarded': False} for i in range(16)]}


def push(scenario):
    devices['on'] = False
    ref = 'dlv_' + (scenario + 'x' * 22)[:22]
    info = {'aps': {'alert': {'title': 'Tap check', 'body': scenario}, 'category': 'tapcheck-media'}, 'pushKitDelivery': {'deviceId': 7}, 'nid': ref}
    rule = lambda id, title, alarm, red=False: {'id': id, 'type': 'RULE', 'title': title, 'rule': id, 'destructive': red, 'alarm': alarm}
    if scenario in ('review', 'chips'): info['pushKitReviewPath'] = 'review/' + ref
    if scenario in ('controls', 'alarm', 'clip'): info['pushKitControlsGrantPath'] = 'controls/' + ref
    if scenario == 'ask': info.update({'pushKitContentPath': 'content/' + ref, 'pushKitControlsGrantPath': 'controls/' + ref})
    if scenario == 'alarm':
        info['pushKitButtons'] = [rule('pk.0', 'Disarm', {'do': 'disarm'}, True)] + [
            rule(f'pk.{i}', f'Bypass {i}', {'do': 'bypass-input', 'device': f'Window {i}'}) for i in (1, 2, 3)] + [rule('pk.4', 'Arm anyway', {'do': 'arm-anyway'})]
    if scenario == 'clip':
        info['pushKitMedia'] = [{'kind': 'VIDEO', 'path': 'artifact:clip'}] + [{'kind': 'IMAGE', 'path': f'artifact:still{i}'} for i in range(6)]
    file = os.path.join(certs, 'push.json')
    with open(file, 'w') as out: json.dump(info, out)
    subprocess.run(['xcrun', 'simctl', 'push', device, 'app.tapcheck.host', file], check=True, stdout=subprocess.DEVNULL)


class Hub(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def answer(self, body, kind='application/json', status=200):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_): pass

    def do_GET(self):
        path = self.path.split('?')[0]
        reference = path.split('/addon/pipeline-analytics/')[-1]
        if path == '/events': return self.answer(json.dumps(events).encode())
        if path.endswith('/frame'): return self.answer(png(640, 360), 'image/png')
        if '/review/' in path: return self.answer(json.dumps(review(reference, 'chips' not in path)).encode())
        if '/controls/' in path:
            events.append('listed the devices')
            print(events[-1], flush=True)
            return self.answer(json.dumps(controls()).encode())
        if '/content/' in path:
            with open(os.path.join(kit, 'Tests/Fixtures/content/ask-word-and-preposition.json'), 'rb') as f: return self.answer(f.read())
        if path.endswith('/a/clip'):
            with open(os.path.join(kit, 'WatchProbeResources/probe-clip.mp4'), 'rb') as f: return self.answer(f.read(), 'video/mp4')
        if '/a/still' in path: return self.answer(png(320, 180), 'image/png')
        self.answer(b'{}', status=404)

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get('Content-Length', 0))).decode(errors='replace')
        if self.path.startswith('/push/'):
            push(self.path[6:])
        elif self.path == '/turn-on': devices['on'] = True
        elif self.path == '/probe': events.append(body)
        elif self.path == '/mark':
            events.append('mark ' + body)
        else: events.append(f'request {self.path} {body[:200]}')
        print(events[-1] if events else '', flush=True)
        self.answer(b'{"result":{"data":{"json":{"status":"ok"}}}}' if 'cameraControls.run' in self.path else b'{"ok":true}')


server = ThreadingHTTPServer(('127.0.0.1', 18618), Hub)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
context.load_cert_chain(os.path.join(certs, 'leaf.pem'), os.path.join(certs, 'leaf.key'))
server.socket = context.wrap_socket(server.socket, server_side=True)
server.serve_forever()
