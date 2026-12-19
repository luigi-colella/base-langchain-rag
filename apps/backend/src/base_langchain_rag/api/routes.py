"""The `/api` routes, declared with Django Ninja, and their OpenAPI document.

The frontend's API client is generated from the document (docs/architecture.md#api-client).
"""

from ninja import NinjaAPI
from ninja.operation import Operation

from base_langchain_rag.api.conversations import conversations_router
from base_langchain_rag.api.documents import documents_router
from base_langchain_rag.api.errors import install_error_handlers
from base_langchain_rag.api.rate_limit import API_LIMIT
from base_langchain_rag.streaming.routes import threads_router


class Api(NinjaAPI):
    """Name each operation after its route function, which the generated client's functions use."""

    def get_openapi_operation_id(self, operation: Operation) -> str:
        """Return the route function's name, such as `list_documents`."""
        return operation.view_func.__name__


api = Api(
    title="Base LangChain RAG",
    version="0.1.0",
    openapi_url="/openapi.json",
    docs_url="/docs",
    throttle=API_LIMIT,
)
install_error_handlers(api)
api.add_router("", documents_router)
api.add_router("", conversations_router)
api.add_router("", threads_router)
