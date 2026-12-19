"""Write the api's OpenAPI document: `python -m base_langchain_rag.api.openapi PATH`.

The frontend's API client is generated from this document (docs/architecture.md#api-client). The
routes are declared at import, so writing the document needs no service, credential or network
access.
"""

import json
import sys
from pathlib import Path
from typing import Any

from base_langchain_rag.api.routes import api


def openapi_document() -> dict[str, Any]:
    """Return the OpenAPI document of the api's routes, as JSON values (string status codes)."""
    return json.loads(json.dumps(api.get_openapi_schema(path_prefix="/api")))


def write_openapi_document(path: Path) -> None:
    """Write the document as indented JSON with a final newline, the same on every platform."""
    text = json.dumps(openapi_document(), indent=2, ensure_ascii=False) + "\n"
    path.write_text(text, encoding="utf-8", newline="\n")


def main(arguments: list[str]) -> None:
    """Write the document to the path given as the only argument."""
    if len(arguments) != 1:
        sys.exit("usage: python -m base_langchain_rag.api.openapi PATH")
    write_openapi_document(Path(arguments[0]))


if __name__ == "__main__":
    main(sys.argv[1:])
