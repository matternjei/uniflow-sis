"""
One-off command to fix Django User first_name/last_name from Firestore user docs.
Designed to run on Cloud Run where Firebase Admin SDK credentials are auto-available.
"""
from django.core.management.base import BaseCommand
from django.contrib.auth.models import User

import firebase_admin
from firebase_admin import credentials, firestore


class Command(BaseCommand):
    help = "Populate empty User first_name/last_name from Firestore user docs"

    def handle(self, **options):
        if not firebase_admin._apps:
            firebase_admin.initialize_app(credentials.ApplicationDefault())

        db = firestore.client()
        users_ref = db.collection("users")

        empty_name_users = User.objects.filter(first_name="")
        self.stdout.write(f"Users with empty first_name: {empty_name_users.count()}")

        updated = 0
        for user in empty_name_users:
            # username is firebase_uid for auto-provisioned users
            uid = user.username
            self.stdout.write(f"  Checking user: username={uid}, email={user.email}")

            # Try user_auth_map to find Firestore user doc ID
            auth_map = db.collection("user_auth_map").document(uid).get()
            fs_user_id = None
            if auth_map.exists:
                fs_user_id = auth_map.to_dict().get("userId")
                self.stdout.write(f"    auth_map found: userId={fs_user_id}")
            else:
                self.stdout.write(f"    auth_map NOT found for uid={uid}")

            # Try Firestore user doc
            name = ""
            for doc_id in filter(None, [fs_user_id, uid]):
                fs_doc = users_ref.document(doc_id).get()
                if fs_doc.exists:
                    data = fs_doc.to_dict()
                    name = data.get("name", "") or data.get("displayName", "")
                    self.stdout.write(f"    doc {doc_id}: name={name}")
                    if name:
                        break
                else:
                    self.stdout.write(f"    doc {doc_id}: NOT FOUND")

            if not name:
                # Also try querying by email
                if user.email:
                    email_query = users_ref.where("email", "==", user.email).limit(1).get()
                    for edoc in email_query:
                        data = edoc.to_dict()
                        name = data.get("name", "") or data.get("displayName", "")
                        self.stdout.write(f"    email query found: {edoc.id} → name={name}")
                        break

            if not name:
                self.stdout.write(f"    SKIP: no name found")
                continue

            parts = name.split(" ", 1)
            user.first_name = parts[0]
            user.last_name = parts[1] if len(parts) > 1 else ""
            user.save(update_fields=["first_name", "last_name"])
            updated += 1
            self.stdout.write(f"  Updated {uid[:12]}... → {name}")

        self.stdout.write(self.style.SUCCESS(f"Done. Updated {updated} users."))
