"use client";

import { useRef, useState, type FormEvent } from "react";
import { LoaderCircle, Trash2, Upload, UserRound, UserX } from "lucide-react";
import { signOut, updateProfile, type Auth, type User } from "@firebase/auth";
import { api, errorText, title, type Profile } from "./lib";

export function ProfileSettings({ auth, user, profile, onPhotoChange, onNameChange, onDeleted }: {
  auth: Auth; user: User; profile: Profile; onPhotoChange: (url: string | null, custom: boolean) => void;
  onNameChange: (name: string) => void;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const input = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [message, setMessage] = useState("");
  const providers = user.providerData.map(provider => provider.providerId === "google.com" ? "Google" :
    provider.providerId === "password" ? "Email and password" : provider.providerId).join(", ") || "Firebase";

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = name.trim();
    if (!displayName || busy || displayName === profile.name) return;
    setBusy(true);
    setIssue("");
    setMessage("");
    try {
      await updateProfile(user, { displayName });
      await user.getIdToken(true);
      const updated = await api<Profile>(user, "/me");
      onNameChange(updated.name);
      setName(updated.name);
      setMessage("Name updated.");
    } catch (error) {
      setIssue(errorText(error));
    } finally {
      setBusy(false);
    }
  }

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
            {busy ? <LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> : <Upload size={16} />} Upload photo</button>
          {profile.has_custom_avatar && <button className="text-button danger" type="button" disabled={busy} onClick={() => void removePhoto()}>
            <Trash2 size={15} /> Remove photo</button>}
        </div>
        <small>JPG, PNG or WebP, up to 3 MB</small>
      </div>
    </section>

    <form className="profile-name-form stack" onSubmit={saveName}>
      <label>Display name
        <input value={name} onChange={event => setName(event.target.value)}
          autoComplete="name" maxLength={80} required disabled={busy || confirmDelete} />
      </label>
      <button className="secondary" type="submit"
        disabled={busy || confirmDelete || !name.trim() || name.trim() === profile.name}>{busy && <LoaderCircle className="app-spinner" size={16} aria-hidden="true" />} Save name</button>
    </form>
    <section className="profile-details">
      <h3>Account details</h3>
      <dl>
        <div><dt>Email</dt><dd>{profile.email}</dd></div>
        <div><dt>Workspace role</dt><dd>{title(profile.role)}</dd></div>
        <div><dt>Sign-in method</dt><dd>{providers}</dd></div>
      </dl>
    </section>

    {!confirmDelete ? <div className="profile-actions">
      <button className="secondary desktop-profile-sign-out" type="button" disabled={busy}
        onClick={() => void signOut(auth).catch(error => setIssue(errorText(error)))}>Sign out</button>
      <button className="secondary danger" type="button" disabled={busy} onClick={() => setConfirmDelete(true)}><UserX size={16} /> Delete my account</button>
    </div> : <section className="profile-delete-confirm">
      <strong>Delete this account?</strong>
      <p>Your sign-in will be removed. Past loans, fines, payments, and activity will remain in the workspace under “Deleted member”. This action cannot be undone.</p>
      <div className="inline-actions">
        <button className="secondary" type="button" disabled={busy} onClick={() => setConfirmDelete(false)}>Keep account</button>
        <button className="delete-confirm" type="button" disabled={busy} onClick={() => void deleteAccount()}>
          {busy ? <LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> : <UserX size={16} />} Delete account
        </button>
      </div>
    </section>}
  </div>;
}
