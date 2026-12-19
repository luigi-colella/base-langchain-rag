"""HTTP api service: uploads, documents, conversations, the RAG graph and streaming.

It is a Django project served over ASGI, its routes declared with Django Ninja
(docs/architecture.md#web-framework). Importing the package configures Django, which Ninja needs
before its own import.
"""

import os

import django

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "base_langchain_rag.api.settings")
django.setup()
