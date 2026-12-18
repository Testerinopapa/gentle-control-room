import json
import ssl
import threading
from http.server import HTTPServer, BaseHTTPRequestHandler
import subprocess
import sys
import tempfile
from pathlib import Path
from shutil import which

openssl = which("openssl") or r"C:\Program Files\Git\usr\bin\openssl.exe"
def issue(*args):
    subprocess.run([openssl, *args], cwd=folder, stderr=subprocess.PIPE, check=True)
context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
with tempfile.TemporaryDirectory() as folder:
    common = ["-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes"]
    issue("req", "-x509", *common, "-subj", "/CN=Test CA", "-days", "1",
          "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign",
          "-keyout", "ca.key", "-out", "ca.pem")
    issue("req", "-new", *common, "-subj", "/CN=localhost", "-keyout", "test.key", "-out", "test.csr")
    Path(folder, "extensions").write_text("subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n")
    issue("x509", "-req", "-in", "test.csr", "-CA", "ca.pem", "-CAkey", "ca.key",
          "-CAcreateserial", "-days", "1", "-extfile", "extensions", "-out", "test.pem")
    context.load_cert_chain(Path(folder, "test.pem"), Path(folder, "test.key"))
    ca = Path(folder, "ca.pem").read_text()
with HTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler) as server:
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    for trusted in (False, True):
        data = {"authorizedLoopback": True, "port": server.server_port}
        if trusted:
            data["labCA"] = ca
        result = subprocess.run([sys.executable, "-I", "tls.py"], input=json.dumps(data),
                                text=True, stdout=subprocess.PIPE, timeout=70, check=True)
        with tempfile.TemporaryDirectory() as inputs:
            Path(inputs, "tls.json").write_text(json.dumps(data))
            code = "require('./review.cjs').review(process.argv[1]).then(r=>console.log(JSON.stringify(r.sslyze)))"
            actual = json.loads(subprocess.check_output(["node", "-e", code, inputs], timeout=60))
        assert actual == {"status": "completed", **json.loads(result.stdout)}
        print(result.stdout)
        report = json.loads(result.stdout)
        assert report["trusted"] == int(trusted) and report["deployments"] == 1
    server.shutdown()
