"use client";

import {
  Activity as ActivityIcon, ArrowDownToLine, ArrowDownRight, ArrowRight, ArrowUpRight, Bell, Box, CalendarDays, MessageCircle,
  Camera, CircleAlert, ClipboardList, Grid2X2, LoaderCircle, PackageCheck, Plus, Search, Users, Wrench, Trash2, TriangleAlert, Menu, X,
} from "lucide-react";
import { signOut, type Auth, type User } from "@firebase/auth";
import { useCallback, useEffect, useState } from "react";
import { Badge, Dialog, EditEquipment, EquipmentDetails, LoanDetails } from "./dialogs";
import {
  api, dateLabel, errorText, title, type Activity, type Asset, type Loan, type Member, type Page, type Profile, type Stats,
} from "./lib";
import { AiAssist, EquipmentChat } from "./ai-assist";
import { RecordFilters } from "./record-filters";
import { NotificationCenter } from "./billing";
import { Brand } from "./sign-in";
import { ProfileSettings } from "./profile-settings";

const tabs = [
  { name: "Overview", icon: Grid2X2 }, { name: "Equipment", icon: Box },
  { name: "Loans", icon: ClipboardList }, { name: "Activity", icon: ActivityIcon },
  { name: "Members", icon: Users }, { name: "AI Finder", icon: MessageCircle }, { name: "Notifications", icon: Bell },
] as const;
type Tab = typeof tabs[number]["name"];
type View = { kind: "equipment"; asset: Asset } | { kind: "edit"; asset?: Asset } | { kind: "loan"; loan: Loan };

function AssetCard({ asset, open }: { asset: Asset; open: () => void }) {
  return <button className="asset-card" onClick={open}>
    <div className="asset-cover">
      {asset.photos[0] ? <img src={asset.photos[0].url} alt="" loading="lazy" referrerPolicy="no-referrer" />
        : <div className="photo-empty"><Camera size={28} /><span>Awaiting photo</span></div>}
      <Badge value={asset.status} />
    </div>
    <div className="asset-info">
      <div><small>{asset.tag} · {asset.category}</small><h3>{asset.name}</h3><p>{asset.location}</p></div>
      <ArrowUpRight size={19} aria-hidden />
    </div>
  </button>;
}

function Empty({ title: heading, message }: { title: string; message: string }) {
  return <div className="empty"><Box size={25} /><h3>{heading}</h3><p>{message}</p></div>;
}

function Pager({ offset, more, setOffset }: { offset: number; more: boolean; setOffset: (value: number) => void }) {
  if (!more && offset === 0) return null;
  return <div className="pager">
    <button className="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Previous</button>
    <span>Page {Math.floor(offset / 50) + 1}</span>
    <button className="secondary" disabled={!more} onClick={() => setOffset(offset + 50)}>Next</button>
  </div>;
}

export function Workspace({ auth, user }: { auth: Auth; user: User }) {
  const [profile, setProfile] = useState<Profile>();
  const [tab, setTab] = useState<Tab>("Overview");
  const [assetPage, setAssets] = useState<Page<Asset>>({ items: [], more: false });
  const [loanPage, setLoans] = useState<Page<Loan>>({ items: [], more: false });
  const [activityPage, setActivity] = useState<Page<Activity>>({ items: [], more: false });
  const [memberPage, setMembers] = useState<Page<Member>>({ items: [], more: false });
  const [stats, setStats] = useState<Stats>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [recordQuery, setRecordQuery] = useState("");
  const [navigation, setNavigation] = useState(0);
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<View>();
  const [busy, setBusy] = useState(true);
  const [fetchIssue, setFetchIssue] = useState("");
  const [toast, setToast] = useState("");
  const [actionIssue, setActionIssue] = useState("");
  const [changingRole, setChangingRole] = useState<string>();
  const [deleteTarget, setDeleteTarget] = useState<Member>();
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const staff = profile?.role === "staff" || profile?.role === "admin";
  const admin = profile?.role === "admin";

  const loadProfile = useCallback(async () => setProfile(await api<Profile>(user, "/me")), [user]);
  const loadData = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ offset: String(offset), search: search.trim(), status: filter });
    const records = new URLSearchParams(recordQuery);
    records.set("offset", String(offset));
    const config = { signal };
    if (tab === "Overview") {
      const [counts, assets, loans] = await Promise.all([
        api<Stats>(user, "/assets/stats", config),
        api<Page<Asset>>(user, "/assets", config),
        api<Page<Loan>>(user, "/loans", config),
      ]);
      if (!signal?.aborted) { setStats(counts); setAssets(assets); setLoans(loans); }
    } else if (tab === "Equipment") {
      const data = await api<Page<Asset>>(user, "/assets?" + params, config);
      if (!signal?.aborted) setAssets(data);
    } else if (tab === "Loans") {
      const data = await api<Page<Loan>>(user, "/loans?" + records, config);
      if (!signal?.aborted) setLoans(data);
    } else if (tab === "Activity") {
      const data = await api<Page<Activity>>(user, "/activity?" + records, config);
      if (!signal?.aborted) setActivity(data);
    } else if (tab === "Members") {
      const data = await api<Page<Member>>(user, "/members?" + params, config);
      if (!signal?.aborted) setMembers(data);
    }
  }, [user, tab, search, filter, offset, recordQuery]);

  useEffect(() => {
    loadProfile().catch(error => setFetchIssue(errorText(error)));
  }, [loadProfile]);

  useEffect(() => {
    if (!profile) return;
    const controller = new AbortController();
    setBusy(true); setFetchIssue("");
    const id = window.setTimeout(() => loadData(controller.signal)
      .catch(error => { if (!controller.signal.aborted) setFetchIssue(errorText(error)); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); }), search ? 250 : 0);
    return () => { window.clearTimeout(id); controller.abort(); };
  }, [loadData, profile, search, navigation]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  function navigate(next: Tab, nextFilter = "") {
    setBusy(true); setSearch(""); setFilter(nextFilter); setOffset(0); setActionIssue(""); setMobileMenuOpen(false);
    setRecordQuery(next === "Loans" && nextFilter ? new URLSearchParams({ status: nextFilter }).toString() : "");
    setNavigation(value => value + 1);
    setTab(next);
  }

  async function refreshAsset(id: number) {
    const asset = await api<Asset>(user, `/assets/${id}`);
    setView({ kind: "equipment", asset });
    await loadData();
  }

  async function exportCsv() {
    setActionIssue("");
    try {
      const blob = await api<Blob>(user, "/loans/export?" + recordQuery);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "assetflow-loans.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setActionIssue(errorText(error)); }
  }

  if (!profile) return <main className="boot"><Brand />
    {fetchIssue ? <>
      <div className="notice error" role="alert">{fetchIssue}</div>
      <div className="inline-actions"><button className="secondary" onClick={() => {
        setFetchIssue(""); void loadProfile().catch(error => setFetchIssue(errorText(error)));
      }}>Retry</button><button className="secondary" onClick={() => void signOut(auth)}>Sign out</button></div>
    </> : <p role="status">Connecting to your workspace…</p>}
  </main>;

  const metrics = [
    { label: "In inventory", value: stats?.total, icon: Box, accent: "teal", hint: "Published equipment", click: () => navigate("Equipment") },
    { label: "Available today", value: stats?.available, icon: PackageCheck, accent: "green", hint: "Ready to request", click: () => navigate("Equipment", "available") },
    { label: "Checked out", value: stats?.checked_out, icon: ArrowUpRight, accent: "indigo", hint: "Currently on loan", click: () => navigate("Equipment", "checked_out") },
    { label: "Overdue loans", value: stats?.overdue, icon: CircleAlert, accent: "amber", hint: staff ? "Past their return date" : "Your late returns", click: () => navigate("Loans", "overdue") },
  ];
  const headings: Record<Tab, string> = {
    Overview: "Workspace overview", Equipment: "Equipment catalog", Loans: staff ? "Loans & requests" : "My loans",
    Activity: "Activity history", Members: "Workspace members", "AI Finder": "Equipment assistant", Notifications: "Notifications",
  };

  const recordFilters = <RecordFilters key={navigation} activity={tab === "Activity"} role={profile.role}
    initialStatus={filter} apply={query => { setOffset(0); setRecordQuery(query); }} />;

  function loanTable(items: Loan[]) {
    return !items.length ? <Empty title={recordQuery ? "No matching loans" : "No loans here"} message={recordQuery ? "Adjust or clear your filters." : "New requests appear here once submitted."} />
      : <div className="table-wrap"><table>
        <thead><tr><th>Equipment</th>{staff && <th>Borrower</th>}<th>Dates</th><th>Status</th><th><span className="sr-only">Action</span></th></tr></thead>
        <tbody>{items.map(loan => <tr key={loan.id}>
          <td data-label="Equipment"><strong>{loan.asset_name}</strong><small>Loan #{loan.id} · {loan.tag}</small></td>
          {staff && <td data-label="Borrower">{loan.borrower_name}</td>}
          <td data-label="Dates">{dateLabel(loan.starts)} – {dateLabel(loan.ends)}</td>
          <td data-label="Status"><Badge value={loan.overdue ? "overdue" : loan.status} /></td>
          <td><button className="text-button" onClick={() => setView({ kind: "loan", loan })}>View <ArrowRight size={14} /></button></td>
        </tr>)}</tbody>
      </table></div>;
  }

  return <div className="shell">
    <aside className="sidebar">
      <Brand />
      <nav id="workspace-nav" className={mobileMenuOpen ? "mobile-nav-open" : ""} aria-label="Workspace">{tabs.filter(item => item.name !== "Members" || admin).map(({ name, icon: Icon }) =>
        <button key={name} className={tab === name ? "selected" : ""} aria-current={tab === name ? "page" : undefined}
          aria-label={name} onClick={() => navigate(name)}><Icon size={19} aria-hidden="true" /><span className="side-label">{name}</span></button>)}
        {mobileMenuOpen && <button type="button" className="workspace-sign-out" onClick={() => void signOut(auth).catch(error => setActionIssue(errorText(error)))}>Sign out</button>}
      </nav>
      <div className="side-bottom">
        <div className="account">
          <button className="avatar" aria-label="Open profile" title="Profile" onClick={() => setProfileOpen(true)}>
            {profile.photo_url ? <img src={profile.photo_url} alt="" referrerPolicy="no-referrer" /> : profile.name.slice(0, 2).toUpperCase()}
          </button>
          <div><strong>{profile.name}</strong><small>{title(profile.role)}</small></div>
          <button className="icon-button mobile-menu-toggle" aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-controls="workspace-nav" aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(value => !value)}>
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>
    </aside>

    <main className="workspace">
      <div className="topline"><span>Workspace <span className="slash">/</span> {tab}</span><span className="today"><CalendarDays size={16} /> {dateLabel(profile.today)}</span></div>
      <div className="content">
        <header className="page-heading">
          <div><h1>{headings[tab]}</h1><p>{tab === "Overview" ? "Track equipment, reservations, and returns in one place."
            : tab === "Equipment" ? "Browse equipment by name, asset tag, category, or location."
            : tab === "Loans" ? "Review requests and track the status of each loan."
            : tab === "AI Finder" ? "Describe what you need and explore matching equipment."
            : tab === "Notifications" ? "Open a notification to see the related loan."
            : tab === "Members" ? "Manage staff access for verified accounts."
            : "Review lending and inventory updates."}</p></div>
          {admin && (tab === "Overview" || tab === "Equipment") &&
            <button className="primary" onClick={() => setView({ kind: "edit" })}><Plus size={18} /> Add equipment</button>}
          {staff && tab === "Loans" && <button className="secondary" onClick={() => void exportCsv()}><ArrowDownToLine size={17} /> Export CSV</button>}
        </header>
        {tab === "AI Finder" && <EquipmentChat user={user} enabled={profile.ai_enabled} open={async id => {
          const asset = await api<Asset>(user, `/assets/${id}`);
          setView({ kind: "equipment", asset });
        }} />}
        {tab === "Notifications" && <NotificationCenter user={user} onOpenLoan={async id => {
          const page = await api<Page<Loan>>(user, "/loans?loan_id=" + id);
          const loan = page.items.find(item => item.id === id);
          if (!loan) throw new Error("Loan is no longer available.");
          setView({ kind: "loan", loan });
        }} />}

        {(fetchIssue || actionIssue) && <div className="notice error" role="alert">
          {fetchIssue || actionIssue}
          {fetchIssue && <button className="text-button" onClick={() => {
            setFetchIssue(""); void loadData().catch(error => setFetchIssue(errorText(error)));
          }}>Retry</button>}
        </div>}
        {toast && <div className="toast" role="status"><PackageCheck size={19} />{toast}</div>}

        {tab === "Overview" && <>
          <div className="metrics">{metrics.map(({ label, value, icon: Icon, accent, hint, click }) =>
            <button className="metric" key={label} onClick={click}>
              <div><span className={`metric-icon ${accent}`}><Icon size={19} /></span><ArrowUpRight size={16} className="muted" /></div>
              <strong>{value ?? "–"}</strong><span>{label}</span><small>{hint}</small>
            </button>)}</div>
          <div className="attention"><span><Wrench size={18} /> {stats?.maintenance ?? "–"} in maintenance</span>
            <span><CalendarDays size={18} /> {stats?.reserved ?? "–"} reserved today</span>
            <button className="text-button" onClick={() => navigate("Loans", "pending")}><ArrowDownRight size={17} /> {stats?.pending ?? "–"} pending requests</button>
          </div>
          {stats && profile.ai_enabled && <AiAssist key={JSON.stringify(stats)} user={user} path="/ai/briefing"
            label="Summarize my dashboard" disclosure="Uses inventory counts and loan totals visible to your role." />}
          <section className="group">
            <div className="section-title"><h2>Equipment</h2><button className="text-button" onClick={() => navigate("Equipment")}>View catalog <ArrowRight size={16} /></button></div>
            {busy ? <Loading /> : assetPage.items.length ? <div className="inventory-grid overview-inventory-grid">{assetPage.items.slice(0, 5).map(asset =>
              <AssetCard key={asset.id} asset={asset} open={() => setView({ kind: "equipment", asset })} />)}</div>
              : <Empty title="No equipment yet" message={admin ? "Add your first item, then upload a photo to publish it." : "Published equipment will appear here."} />}
          </section>
          <section className="group"><div className="section-title"><h2>Recent loans</h2><button className="text-button" onClick={() => navigate("Loans")}>View loans <ArrowRight size={16} /></button></div>
            {busy ? <Loading /> : loanTable(loanPage.items.slice(0, 5))}
          </section>
        </>}

        {tab === "Equipment" && <section className="group">
          <div className="toolbar">
            <label className="search"><Search size={17} /><span className="sr-only">Search equipment</span>
              <input type="search" value={search} maxLength={100} placeholder="Search equipment…" onChange={event => { setOffset(0); setSearch(event.target.value); }} /></label>
            <label><span className="sr-only">Equipment status</span><select value={filter} onChange={event => { setOffset(0); setFilter(event.target.value); }}>
              <option value="">All statuses</option>{["available", "reserved", "checked_out", "maintenance", ...(staff ? ["draft"] : [])].map(value => <option key={value} value={value}>{title(value)}</option>)}
            </select></label>
          </div>
          {busy ? <Loading /> : assetPage.items.length ? <div className="inventory-grid">{assetPage.items.map(asset =>
            <AssetCard key={asset.id} asset={asset} open={() => setView({ kind: "equipment", asset })} />)}</div>
            : <Empty title="No matching equipment" message={search || filter ? "Try another search or status." : "Equipment will appear here once added to the workspace."} />}
          {!busy && <Pager offset={offset} more={assetPage.more} setOffset={setOffset} />}
        </section>}

        {tab === "Loans" && <section className="group">
          {recordFilters}
          {busy ? <Loading /> : <>{loanTable(loanPage.items)}<Pager offset={offset} more={loanPage.more} setOffset={setOffset} /></>}
        </section>}

        {tab === "Activity" && <section className="group">{recordFilters}{busy ? <Loading /> : activityPage.items.length
          ? <ul className="activity-list">{activityPage.items.map(item => <li key={item.id}>
            <span className="metric-icon teal"><ActivityIcon size={17} /></span>
            <div><strong>{title(item.action)}{item.asset_name && ` · ${item.asset_name}`}</strong>
              <small>{item.loan_id && `Loan #${item.loan_id} · `}{item.actor} · {new Date(item.created_at).toLocaleString(undefined, { timeZone: "UTC" })} UTC</small>{item.detail && <p>{item.detail}</p>}</div>
          </li>)}</ul> : <Empty title={recordQuery ? "No matching activity" : "No activity yet"} message={recordQuery ? "Adjust or clear your filters." : "Lending events appear here as people use the workspace."} />}
          {!busy && <Pager offset={offset} more={activityPage.more} setOffset={setOffset} />}
        </section>}

        {tab === "Members" && <section className="group">
          <div className="toolbar"><label className="search"><Search size={17} /><span className="sr-only">Search members</span>
            <input type="search" value={search} maxLength={100} placeholder="Search name or email…" onChange={event => { setOffset(0); setSearch(event.target.value); }} /></label></div>
          {busy ? <Loading /> : memberPage.items.length ? <div className="table-wrap"><table>
            <thead><tr><th>Member</th><th>Role</th><th><span className="sr-only">Action</span></th></tr></thead>
            <tbody>{memberPage.items.map(member => <tr key={member.uid}><td data-label="Member"><strong>{member.name}</strong><small>{member.email}</small></td>
              <td data-label="Role">{title(member.role)}</td><td>{member.role !== "admin" && <div className="inline-actions"><button className="secondary" disabled={Boolean(changingRole)} onClick={async () => {
                setChangingRole(member.uid); setActionIssue("");
                try {
                  await api(user, `/members/${encodeURIComponent(member.uid)}/role`, { method: "PATCH", body: JSON.stringify({ role: member.role === "staff" ? "borrower" : "staff" }) });
                  setToast("Member role updated.");
                  await loadData();
                } catch (error) { setActionIssue(errorText(error)); } finally { setChangingRole(undefined); }
              }}>{changingRole === member.uid ? "Saving…" : member.role === "staff" ? "Remove staff access" : "Grant staff access"}</button>
                <button className="secondary danger" disabled={Boolean(changingRole)} onClick={() => {
                  setActionIssue("");
                  setDeleteTarget(member);
                }}><Trash2 size={15} /> Delete account</button></div>}</td>
            </tr>)}</tbody>
          </table></div> : <Empty title="No matching members" message="Accounts appear here after verified users sign in." />}
          {!busy && <Pager offset={offset} more={memberPage.more} setOffset={setOffset} />}
        </section>}
      </div>
    </main>

    {deleteTarget && <Dialog close={() => { if (!changingRole) setDeleteTarget(undefined); }} title="Delete member account">
      <div className="stack">
        <div className="delete-warning-icon"><TriangleAlert size={22} /></div>
        <div className="stack delete-copy">
          <strong>Delete {deleteTarget.name}?</strong>
          <p>This removes their Firebase sign-in and workspace access. Their loans, fines, payments, and activity history will be kept under “Deleted member”.</p>
          <p className="delete-email">{deleteTarget.email}</p>
          <p>This action cannot be undone.</p>
        </div>
        {actionIssue && <div className="notice error" role="alert">{actionIssue}</div>}
        <div className="inline-actions delete-actions">
          <button type="button" className="secondary" disabled={Boolean(changingRole)} onClick={() => setDeleteTarget(undefined)}>Cancel</button>
          <button type="button" className="delete-confirm" disabled={Boolean(changingRole)} onClick={async () => {
            setChangingRole(deleteTarget.uid); setActionIssue("");
            try {
              await api(user, `/members/${encodeURIComponent(deleteTarget.uid)}`, { method: "DELETE" });
              setToast("Account deleted.");
              setDeleteTarget(undefined);
              if (memberPage.items.length === 1 && offset > 0) setOffset(offset - 50);
              else await loadData();
            } catch (error) { setActionIssue(errorText(error)); }
            finally { setChangingRole(undefined); }
          }}>{changingRole === deleteTarget.uid ? <><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Deleting account…</> : <><Trash2 size={16} /> Delete account</>}</button>
        </div>
      </div>
    </Dialog>}

    {profileOpen && <Dialog close={() => setProfileOpen(false)} title="Your profile">
      <ProfileSettings auth={auth} user={user} profile={profile}
        onNameChange={name => setProfile(current => current ? { ...current, name } : current)}
        onPhotoChange={(photo_url, has_custom_avatar) => setProfile(current => current
          ? { ...current, photo_url, has_custom_avatar } : current)}
        onDeleted={() => setProfileOpen(false)} />
    </Dialog>}

    {view && <Dialog close={() => setView(undefined)} title={view.kind === "loan" ? view.loan.asset_name
      : view.kind === "edit" ? view.asset ? "Edit equipment" : "Add equipment" : view.asset.name}>
      {view.kind === "edit" && <EditEquipment aiEnabled={profile.ai_enabled} asset={view.asset} user={user} saved={async id => {
        setToast(view.asset ? "Equipment updated." : "Draft saved. Add a photo to publish.");
        await refreshAsset(id);
      }} />}
      {view.kind === "equipment" && <>
        {admin && <button className="text-button edit-link" onClick={() => setView({ kind: "edit", asset: view.asset })}>Edit equipment</button>}
        <EquipmentDetails key={view.asset.id} asset={view.asset} profile={profile} user={user}
          refresh={() => refreshAsset(view.asset.id)} notify={setToast} onDelete={async () => {
            await api(user, `/assets/${view.asset.id}`, { method: "DELETE" });
            setView(undefined); setToast("Equipment deleted.");
            await loadData();
          }} />
      </>}
      {view.kind === "loan" && <LoanDetails key={view.loan.id} loan={view.loan} profile={profile} user={user} finish={async message => {
        setView(undefined); setToast(message);
        try { await loadData(); } catch (error) { setFetchIssue(errorText(error)); }
      }} />}
    </Dialog>}
  </div>;
}

function Loading() {
  return <div className="loading" role="status"><LoaderCircle className="app-spinner" size={16} aria-hidden="true" /> Loading…</div>;
}
