"""Generates the bundled sample datasets (run once; output is committed)."""
import csv, json, pathlib

HERE = pathlib.Path(__file__).parent
P = {
 "plans": "Nimbus Vault offers three plans: Starter, Team, and Enterprise. The Starter plan includes 200 GB of storage and supports up to 3 devices. The Team plan includes 2 TB of pooled storage for up to 25 users. Enterprise storage is unlimited and is priced per seat.",
 "retention": "Deleted files are kept in the Recycle Bin for 30 days on Starter and 90 days on Team. Enterprise administrators can set a custom retention period of up to 7 years. Files permanently removed from the Recycle Bin cannot be recovered by support.",
 "encryption": "All backups are encrypted with AES-256 before they leave the device. Data in transit is protected with TLS 1.3. Enterprise customers can bring their own keys through AWS KMS or Azure Key Vault. Nimbus Vault staff cannot read customer files when customer-managed keys are enabled.",
 "versioning": "File versioning keeps the last 50 versions of every file. Versions older than 1 year are pruned automatically, except on Enterprise where pruning can be disabled. Large files are uploaded in 8 MB chunks, and interrupted uploads resume from the last completed chunk.",
 "support": "Starter customers receive email support with a 48-hour first-response target. Team customers receive chat and email support with an 8-hour first-response target. Enterprise customers get a dedicated success manager and a 1-hour response target for priority-one incidents. The Enterprise uptime commitment is 99.95% per calendar month.",
 "sso": "Single sign-on is available on Team and Enterprise plans and supports SAML 2.0 and OpenID Connect. SCIM user provisioning is available only on Enterprise. Admins can enforce two-factor authentication for all members from the Security page.",
 "restore": "Users can restore a single file from the web app or the desktop client. Full-device restores larger than 1 TB can be shipped on an encrypted drive, which arrives within 5 business days. Shipped restores are free for Enterprise and cost $99 per drive on other plans.",
 "regions": "Customers choose a data region when the account is created: United States, European Union, or India. The region cannot be changed after creation. EU data is stored in Frankfurt and Dublin, and India data is stored in Mumbai.",
 "billing": "Annual billing is 20% cheaper than monthly billing. Refunds are available within 14 days of the first purchase. Downgrades take effect at the end of the current billing period.",
 "limits": "The maximum size for a single file is 250 GB. The desktop client runs on Windows 10 or later, macOS 12 or later, and Ubuntu 22.04. Mobile apps can back up photos and videos but not system settings.",
}
U = "The provided context does not contain this information."
rag = [
 ("How much storage does the Starter plan include?", "plans", "The Starter plan includes 200 GB of storage.", "factual"),
 ("How many users does the Team plan support?", "plans", "The Team plan supports up to 25 users with 2 TB of pooled storage.", "numeric"),
 ("How long are deleted files kept on the Team plan?", "retention", "Deleted files are kept for 90 days on the Team plan.", "numeric"),
 ("Can support recover files that were permanently removed from the Recycle Bin?", "retention", "No, files permanently removed from the Recycle Bin cannot be recovered by support.", "policy"),
 ("What encryption protects backups at rest and in transit?", "encryption", "Backups are encrypted with AES-256, and data in transit is protected with TLS 1.3.", "factual"),
 ("Which key management services can Enterprise customers use to bring their own keys?", "encryption", "Enterprise customers can bring their own keys through AWS KMS or Azure Key Vault.", "factual"),
 ("How many versions of a file does Nimbus Vault keep?", "versioning", "It keeps the last 50 versions of every file.", "numeric"),
 ("What happens if a large upload is interrupted?", "versioning", "Large files upload in 8 MB chunks, so an interrupted upload resumes from the last completed chunk.", "reasoning"),
 ("What is the first-response target for Team customers?", "support", "Team customers have an 8-hour first-response target for chat and email support.", "numeric"),
 ("What uptime does Nimbus Vault commit to for Enterprise customers?", "support", "The Enterprise uptime commitment is 99.95% per calendar month.", "numeric"),
 ("Is SCIM user provisioning available on the Team plan?", "sso", "No, SCIM user provisioning is available only on the Enterprise plan.", "policy"),
 ("Which single sign-on protocols are supported?", "sso", "Single sign-on supports SAML 2.0 and OpenID Connect.", "factual"),
 ("How much does a shipped restore drive cost for a Team customer?", "restore", "A shipped restore costs $99 per drive for a Team customer; it is free only on Enterprise.", "multi-hop"),
 ("How long does a shipped restore drive take to arrive?", "restore", "The encrypted drive arrives within 5 business days.", "numeric"),
 ("Can a customer move their data from the EU region to the US region later?", "regions", "No, the data region cannot be changed after the account is created.", "policy"),
 ("Where is India region data stored?", "regions", "India region data is stored in Mumbai.", "factual"),
 ("How much cheaper is annual billing than monthly billing?", "billing", "Annual billing is 20% cheaper than monthly billing.", "numeric"),
 ("What is the refund window?", "billing", "Refunds are available within 14 days of the first purchase.", "numeric"),
 ("What is the largest single file that can be backed up?", "limits", "The maximum single file size is 250 GB.", "numeric"),
 ("Can the mobile app back up system settings?", "limits", "No, the mobile apps back up photos and videos but not system settings.", "policy"),
 ("A Team customer deleted a file 60 days ago. Can it still be restored from the Recycle Bin?", "retention", "Yes, the Team plan keeps deleted files for 90 days, so a file deleted 60 days ago can still be restored.", "multi-hop"),
 ("Does Nimbus Vault offer a student discount?", "billing", U, "unanswerable"),
 ("Which city hosts United States region data?", "regions", U, "unanswerable"),
 ("What is the per-seat price of the Enterprise plan?", "plans", U, "unanswerable"),
 ("How long are deleted files kept on the Starter plan?", "encryption", "Deleted files are kept for 30 days on the Starter plan.", "retrieval-miss"),
 ("What is the maximum size of a single file?", "sso", "The maximum single file size is 250 GB.", "retrieval-miss"),
 ("Which operating systems does the desktop client support?", "limits", "The desktop client supports Windows 10 or later, macOS 12 or later, and Ubuntu 22.04.", "factual"),
 ("Which plans include single sign-on?", "sso", "Single sign-on is available on the Team and Enterprise plans.", "factual"),
]
items = []
for i, (q, p, ref, cat) in enumerate(rag, 1):
    meta = {"source_doc": p}
    if cat == "unanswerable":
        meta["answerable"] = False
    items.append({"id": f"nv-{i:03d}", "question": q, "context": P[p], "reference": ref, "category": cat, "metadata": meta})
rag_ds = {"name": "Nimbus Vault Docs QA", "description": "Retrieval-augmented QA over product documentation for a fictional backup service. Includes unanswerable questions and deliberate retrieval misses to test hallucination and retrieval-failure detection.", "items": items}

math = [
 ("A train travels 180 km in 2.5 hours. What is its average speed in km/h?", "72 km/h"),
 ("A shirt costs $40 and is discounted by 25%. What is the sale price?", "$30"),
 ("If 3 pencils cost $1.20, how much do 10 pencils cost?", "$4"),
 ("A rectangle has a perimeter of 36 cm and a length of 12 cm. What is its width?", "6 cm"),
 ("What is 15% of 240?", "36"),
 ("A tank fills at 8 litres per minute. How many minutes does it take to fill 200 litres?", "25 minutes"),
 ("Sara is 4 years older than Tom. In 6 years their ages will add up to 40. How old is Tom now?", "12 years old"),
 ("How many seconds are there in 3.5 hours?", "12,600 seconds"),
 ("A recipe needs 3 eggs for 12 cookies. How many eggs are needed for 30 cookies?", "7.5 eggs"),
 ("The average of five numbers is 18. Four of them are 10, 15, 20 and 25. What is the fifth number?", "20"),
 ("A server handles 1,200 requests per minute. How many requests does it handle in a 24-hour day?", "1,728,000 requests"),
 ("A model's accuracy improves from 72% to 81%. What is the improvement in percentage points?", "9 percentage points"),
]
math_ds = {"name": "Arithmetic Word Problems", "description": "Short multi-step word problems with a single numeric answer. Good for comparing direct-answer vs. step-by-step prompts.",
           "items": [{"id": f"wp-{i:03d}", "question": q, "context": None, "reference": a, "category": "math" if i % 3 else "reasoning", "metadata": {}} for i, (q, a) in enumerate(math, 1)]}

ext = [
 ("Hi, this is Priya Nair writing from Pune. My invoice #4471 shows the wrong amount.", {"name": "Priya Nair", "city": "Pune", "invoice": "4471"}),
 ("Rahul Mehta (Bengaluru) here — I can't find invoice 9032 in my dashboard.", {"name": "Rahul Mehta", "city": "Bengaluru", "invoice": "9032"}),
 ("Sending this from Chennai. Name: Kavya Iyer. Reference invoice 1188.", {"name": "Kavya Iyer", "city": "Chennai", "invoice": "1188"}),
 ("Arjun Shah, Ahmedabad office. Invoice no. 5520 was charged twice.", {"name": "Arjun Shah", "city": "Ahmedabad", "invoice": "5520"}),
 ("Hello from Kolkata! I'm Meera Das and invoice 6604 has the wrong GST number.", {"name": "Meera Das", "city": "Kolkata", "invoice": "6604"}),
 ("This is Vikram Rao in Hyderabad; please resend invoice 2079.", {"name": "Vikram Rao", "city": "Hyderabad", "invoice": "2079"}),
]
ext_ds = {"name": "Support Ticket Extraction (JSON)", "description": "Structured extraction of name, city and invoice number into JSON. Tests format adherence.",
          "items": [{"id": f"ex-{i:03d}", "question": t, "context": t, "reference": json.dumps(r), "category": "extraction", "metadata": {"expected_format": "json"}} for i, (t, r) in enumerate(ext, 1)]}


def main() -> None:
  for slug, ds in {"nimbus_docs_qa": rag_ds, "word_problems": math_ds, "ticket_extraction": ext_ds}.items():
      (HERE / f"{slug}.json").write_text(json.dumps(ds, indent=2, ensure_ascii=False))
  root = HERE.parents[2] / "samples"
  root.mkdir(exist_ok=True)
  with open(root / "nimbus_docs_qa.csv", "w", newline="") as f:
      w = csv.writer(f); w.writerow(["id", "question", "context", "reference", "category", "answerable"])
      for it in rag_ds["items"]:
          w.writerow([it["id"], it["question"], it["context"], it["reference"], it["category"], str(it["metadata"].get("answerable", True)).lower()])
  (root / "word_problems.json").write_text(json.dumps([{k: v for k, v in it.items() if k != "metadata"} for it in math_ds["items"]], indent=2))
  print("ok", len(rag_ds["items"]), len(math_ds["items"]), len(ext_ds["items"]))


if __name__ == "__main__":
    main()
