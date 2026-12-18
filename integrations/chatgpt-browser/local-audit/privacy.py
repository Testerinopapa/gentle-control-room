"""Use the built-in English pattern recognizers without downloading an NLP model."""
import json
import sys
from importlib.metadata import version
import tldextract

# EmailRecognizer calls this module-level helper. Use the packaged suffix
# snapshot only and never populate a cache or refresh the list over HTTP.
tldextract.extract = tldextract.TLDExtract(suffix_list_urls=(), cache_dir=None)
from presidio_analyzer.predefined_recognizers import EmailRecognizer, CreditCardRecognizer
from presidio_anonymizer import AnonymizerEngine
from presidio_anonymizer.entities import OperatorConfig

text = sys.stdin.buffer.read().decode("utf-8")
emails = EmailRecognizer().analyze(text, entities=["EMAIL_ADDRESS"])
cards = CreditCardRecognizer().analyze(text, entities=["CREDIT_CARD"])
redacted = AnonymizerEngine().anonymize(
    text=text, analyzer_results=emails + cards,
    operators={"DEFAULT": OperatorConfig("redact", {})},
)
# Even the redacted string may contain unrecognized sensitive values.
print(json.dumps({"version": version("presidio-analyzer"),
                  "emails": len(emails), "cards": len(cards)}))
