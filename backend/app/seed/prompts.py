"""Starter prompt library seeded on first run."""

DOCS_SYSTEM = "You are a support assistant for Nimbus Vault, a cloud backup service."

PROMPTS = [
    {
        "name": "Docs QA",
        "description": "Answer customer questions from retrieved documentation.",
        "tags": ["rag", "support"],
        "versions": [
            {
                "notes": "Baseline: minimal instruction.",
                "system_prompt": None,
                "template": "Answer the question.\n\nContext:\n{{context}}\n\nQuestion: {{question}}\nAnswer:",
            },
            {
                "notes": "Grounded: restrict to context, explicit abstention, exact figures.",
                "system_prompt": DOCS_SYSTEM,
                "template": (
                    "Use only the context below to answer. If the answer is not in the context, reply exactly: "
                    "\"The provided context does not contain this information.\"\n"
                    "Be concise and quote exact numbers from the context.\n\n"
                    "Context:\n{{context}}\n\nQuestion: {{question}}"
                ),
            },
        ],
    },
    {
        "name": "Word Problem Solver",
        "description": "Solve short arithmetic word problems.",
        "tags": ["reasoning", "math"],
        "versions": [
            {"notes": "Direct answer.", "system_prompt": None,
             "template": "Answer with the final result only, including units.\n\n{{question}}"},
            {"notes": "Chain-of-thought.", "system_prompt": None,
             "template": "Think through the problem step by step, then give the final answer with units on the last line.\n\n{{question}}"},
        ],
    },
    {
        "name": "Ticket Extractor",
        "description": "Extract structured fields from a support message.",
        "tags": ["extraction", "json"],
        "versions": [
            {"notes": "JSON only.", "system_prompt": "You extract data and reply with JSON only. No prose, no code fences.",
             "template": "Extract the customer's name, city and invoice number from the message.\n"
                         "Return JSON with keys \"name\", \"city\", \"invoice\" (string).\n\nMessage: {{question}}"},
        ],
    },
]
