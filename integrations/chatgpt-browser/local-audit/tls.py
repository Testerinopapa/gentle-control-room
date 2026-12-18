"""Certificate check for an explicitly opted-in loopback lab only."""
import json
import sys
from importlib.metadata import version

from pathlib import Path
from tempfile import TemporaryDirectory

data = json.load(sys.stdin.buffer)
ca = data.pop("labCA", None)
if (set(data) != {"authorizedLoopback", "port"} or data["authorizedLoopback"] is not True
        or type(data["port"]) is not int or not 1024 <= data["port"] <= 65535):
    raise ValueError()

from sslyze import Scanner, ServerNetworkLocation, ServerScanRequest, ScanCommand, ScanCommandsExtraArguments
from sslyze.plugins.certificate_info.implementation import CertificateInfoExtraArgument

location = ServerNetworkLocation(hostname="localhost", ip_address="127.0.0.1", port=data["port"])
temp = TemporaryDirectory()
extra = ScanCommandsExtraArguments()
if ca is not None:
    path = Path(temp.name) / "ca.pem"
    path.write_text(ca, encoding="ascii")
    extra = ScanCommandsExtraArguments(certificate_info=CertificateInfoExtraArgument(custom_ca_file=path))
request = ServerScanRequest(server_location=location, scan_commands={ScanCommand.CERTIFICATE_INFO},
                            scan_commands_extra_arguments=extra)
scanner = Scanner(per_server_concurrent_connections_limit=1, concurrent_server_scans_limit=1)
scanner.queue_scans([request])
result, = scanner.get_results()
deployments = result.scan_result.certificate_info.result.certificate_deployments
if not deployments or not all(item.path_validation_results for item in deployments):
    raise ValueError()
print(json.dumps({"version": version("sslyze"),
                  "protocol": result.connectivity_result.highest_tls_version_supported.name,
                  "labCA": ca is not None, "deployments": len(deployments),
                  "trusted": sum(bool(item.verified_certificate_chain) for item in deployments)}))
