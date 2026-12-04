"use client";

import { useRef, useState } from "react";
import { Camera, LoaderCircle, LogOut, Trash2, Upload, UserRound, UserX } from "lucide-react";
import { signOut, type Auth, type User } from "@firebase/auth";
import { api, errorText, title, type Profile } from "./lib";

export function ProfileSettings({ auth, user, profile, onPhotoChange, onDeleted, onClose }: {
  auth: Auth; user: User; profile: Profile; onPhotoChange: (url: string | null, custom: boolean) => void;
  onDeleted: () => void; onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [message, setMessage] = useState("");
  const providers = user.providerData.map(provider => provider.providerId === "google.com" ? "Google" :
    provider.providerId === "password" ? "Email and password" : provider.providerId).join(", ") || "Firebase";

  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { setIssue("Choose an image under 3 MB."); return; }
    setBusy(true); setIssue(""); setMessage("");
    try {
      const data = new FormData();
      data.set("file", file);
      const result = await api<{photo_url: string}>(user, "/me/avatar", { method: "POST", body: data });
      onPhotoChange(result.photo_url, true);
      setMessage("Profile photo updated.");
    } catch (error) { setIssue(errorText(error)); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  }

  async function removePhoto() {
    setBusy(true); setIssue(""); setMessage("");
    try {
      const result = await api<{photo_url: string | null}>(user, "/me/avatar", { method: "DELETE" });
      onPhotoChange(result.photo_url, false);
      setMessage(result.photo_url ? "Uploaded photo removed. Google profile photo restored." : "Profile photo removed.");
    } catch (error) { setIssue(errorText(error)); }
    finally { setBusy(false); }
  }

  async function deleteAccount() {
    setBusy(true); setIssue("");
    try {
      await api(user, "/me", { method: "DELETE" });
      await signOut(auth);
      onDeleted();
    } catch (error) { setIssue(errorText(error)); }
    finally { setBusy(false); }
  }

  return <div className="profile-settings stack">
    {issue && <div className="notice error" role="alert">{issue}</div>}
    {message && <div className="notice success" role="status">{message}</div>}
    <section className="profile-card">
      <div className="profile-photo">{profile.photo_url
        ? <img src={profile.photo_url} alt={profile.name + " profile"} referrerPolicy="no-referrer" />
        : <UserRound size={30} />}</div>
      <div className="profile-photo-info"><strong>{profile.name}</strong><small>{profile.photo_url && !profile.has_custom_avatar ? "Using Google profile photo" : profile.has_custom_avatar ? "Custom profile photo" : "Add a profile photo"}</small>
        <div className="inline-actions">
          <input ref={input} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload profile photo"
            onChange={event => void upload(event.currentTarget.files?.[0])} />
          <button className="secondary" type="button" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <LoaderCircle className="spin" size={16} /> : <Upload size={16} />} Upload photo</button>
          {profile.has_custom_avatar && <button className="text-button danger" type="button" disabled={busy} onClick={() => void removePhoto()}>
            <Trash2 size={15} /> Remove photo</button>}
        </div>
        <small>JPG, PNG or WebP, up to 3 MB</small>
      </div>
    </section>

    <section className="profile-details">
      <h3>Account details</h3>
      <dl>
        <div><dt>Name</dt><dd>{profile.name}</dd></div>
        <div><dt>Email</dt><dd>{profile.email}</dd></div>
        <div><dt>Workspace role</dt><dd>{title(profile.role)}</dd></div>
        <div><dt>Sign-in method</dt><dd>{providers}</dd></div>
        <div><dt>Firebase account ID</dt><dd>{user.uid}</dd></div>
      </dl>
    </section>

    {!confirmDelete ? <div className="profile-actions">
      <button className="secondary" type="button" disabled={busy} onClick={() => void signOut(auth)}><LogOut size={16} /> Sign out</button>
      <button className="secondary danger" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}><UserX size={16} /> Delete my account</button>
    </div> : <section className="profile-delete-confirm">
      <strong>Delete this account?</strong>
      <p>Your sign-in will be removed. Past loans, fines, payments, and activity will remain in the workspace under “Deleted member”. This action cannot be undone.</p>
      <div className="inline-actions">
        <button className="secondary" type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep account</button>
        <button className="delete-confirm" type="button" disabled={busy} onClick={() => void deleteAccount()}>
          {busy ? <LoaderCircle className="spin" size={16} /> : <UserX size={16} />} Delete account
        </button>
      </div>
    </section>}
  </div>;
}
