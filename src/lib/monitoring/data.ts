/**
 * NOC monitoring reference (from the Free Wi-Fi Field Guide, Part 5 "Monitoring").
 * Plain data: edit here when a link, tool or contract changes.
 * Logins and passwords are NOT stored here: they stay in the NOC File.
 */

export type Link = { label: string; url: string };

export const NOC_FILE: Link = {
  label: "NOC File (tools and logins)",
  url: "https://docs.google.com/spreadsheets/d/1e31XT0xbIL3fdEsDbhCh6JNXyXvk9vjTWNgB5FFWqv4/edit",
};
export const DAILY_SHEET: Link = {
  label: "Daily Monitoring sheet (online / offline)",
  url: "https://docs.google.com/spreadsheets/d/1_GNI23LZGaVBM_HBeflmbcG5A2Na2xv3OQFSW24gOLQ/edit",
};
export const COORDINATORS: Link = {
  label: "Site coordinators list",
  url: "https://docs.google.com/spreadsheets/d/1c-57RtxcE9_iuAsw9Rz5PzsPRtSv0i6m/edit?gid=1453987344#gid=1453987344",
};
export const CLIENT_DATA: Link = {
  label: "Client data sheet (unique / total users, consumption)",
  url: "https://docs.google.com/spreadsheets/d/1gccB2q3eJxLYvqW61ntkBUPllYj9kULLasf4WEDd4oI/edit#gid=682920318",
};
export const DECLARATION: Link = {
  label: "Site declaration sheet",
  url: "https://docs.google.com/spreadsheets/d/1tjxT41xRlQmIA6YR2NqILJEC6RFQ6LtxRZYgJMyRbio/edit",
};
export const NMS: Link = { label: "NMSv2 Ops", url: "https://nms-v2-web-rgkvi7273a-as.a.run.app/ops" };
export const NOC_REPORT_TEMPLATE: Link = {
  label: "NOC Report template (PIALEOS PS, copy the sheet)",
  url: "https://docs.google.com/spreadsheets/d/11KVVghyKZn_eAMmeU_m0_egBtyCv1prMFWb2E5jzLco/edit",
};
export const SLA_TRACKER_SAMPLE: Link = {
  label: "SLA uptime & extension tracker (sample)",
  url: "https://docs.google.com/spreadsheets/d/1ZKJCe1zG9X3SQwgNoJR-u_sh-F7aEVgO1xDorhQxPec/edit",
};

export type FlowStep = { n: number; title: string; when: "Daily" | "Monthly" | "Always" | "Goal"; text: string; output: string; links: Link[]; inApp?: { label: string; href: string } };

export const FLOW: FlowStep[] = [
  {
    n: 1,
    title: "Check the cloud tool",
    when: "Daily",
    text: "Log in to the contractor's cloud controller for the project (WIS, Ruijie, Omada, UniFi, Huawei, Meraki…). For each site check: online or offline, APs up, clients and data.",
    output: "Status of every site, every day.",
    links: [NOC_FILE],
  },
  {
    n: 2,
    title: "Mark online / offline",
    when: "Daily",
    text: "Mark each site online or offline in the Daily Monitoring sheet (always use this link; the sheet gets updated). For a down site, call the site coordinator to verify the issue on site (power, equipment, cabling), note the start of downtime, and coordinate with the contractor until it is back up.",
    output: "Daily status per site, with down sites verified and flagged.",
    links: [DAILY_SHEET, COORDINATORS],
  },
  {
    n: 3,
    title: "Report daily (email & Viber)",
    when: "Daily",
    text: "Every day, update this ticketing system for each down site (open, follow up, close when it is back up). Then send the daily report by email and post it in the Viber group: sites up and down per project, new and closed tickets, and what the contractor promised.",
    output: "Daily email and Viber report, with the tickets up to date.",
    links: [],
    inApp: { label: "Open a ticket", href: "/tickets/new" },
  },
  {
    n: 4,
    title: "Input client data",
    when: "Monthly",
    text: "From the cloud tool, get each site's unique users, total users and total data consumption, and enter them in the client data sheet (Clients LC2 Free Wi-Fi 2026) in your own tab. It rolls up per province and per project.",
    output: "Unique users, total users and consumption per site, every month.",
    links: [CLIENT_DATA],
  },
  {
    n: 5,
    title: "Declare every site",
    when: "Always",
    text: "Every site must be in the declaration sheet with its correct details. A site that is not declared cannot appear in NMSv2.",
    output: "All active sites declared.",
    links: [DECLARATION],
  },
  {
    n: 6,
    title: "NMSv2 Ops",
    when: "Goal",
    text: "The final goal: all declared sites live in NMSv2 Ops through the contractors' APIs, so the region's uptime is in one view.",
    output: "Every site visible and monitored in NMSv2.",
    links: [NMS],
  },
];

export type Tool = { name: string; match: string | null; url: string; host: string; note?: string };

export const TOOLS: Tool[] = [
  { name: "Ruijie Cloud", match: "Ruijie", url: "https://cloud-as.ruijienetworks.com/", host: "cloud-as.ruijienetworks.com" },
  {
    name: "Ruijie WIS Cloud",
    match: null,
    url: "https://wiscloud.ruijienetworks.com/cmn/user/login",
    host: "wiscloud.ruijienetworks.com",
    note: "Ruijie login for the WIS accounts. Use it when a Ruijie site is under a WIS account.",
  },
  { name: "Omada Cloud", match: "Omada", url: "https://omada.tplinkcloud.com/", host: "omada.tplinkcloud.com" },
  { name: "Huawei Cloud", match: "Huawei", url: "https://ekit.huawei.com/", host: "ekit.huawei.com" },
  { name: "Cisco Meraki", match: "Meraki", url: "https://dashboard.meraki.com/", host: "dashboard.meraki.com" },
  { name: "Ubiquiti Server", match: "Ubiquiti Server", url: "https://unifi.ui.com/", host: "unifi.ui.com" },
  {
    name: "NMSv2 Ops",
    match: null,
    url: NMS.url,
    host: "NMSv2 Ops",
    note: "The final view: every declared site from all contracts, pulled through the contractors' APIs.",
  },
];

export type MonitoredContract = { contract: string; sites: number; aps: number; tool: string };

/** The contracts we monitor (field guide, "Sites we monitor"). */
export const CONTRACTS: MonitoredContract[] = [
  { contract: "Addt'l - PIALEOS PP", sites: 11, aps: 22, tool: "Ruijie" },
  { contract: "Addt'l - PIALEOS PS", sites: 16, aps: 32, tool: "Ruijie" },
  { contract: "e-Learning CO", sites: 23, aps: 69, tool: "Ruijie" },
  { contract: "Mabalacat POP", sites: 11, aps: 22, tool: "Omada" },
  { contract: "PIALEOS - Gov Supt (NGA)", sites: 15, aps: 30, tool: "Ruijie" },
  { contract: "PIALEOS - Gov Supt (PDRRMO)", sites: 11, aps: 22, tool: "Ruijie" },
  { contract: "PIALEOS - PP", sites: 30, aps: 60, tool: "Ruijie" },
  { contract: "PIALEOS - PS", sites: 41, aps: 82, tool: "Ruijie" },
  { contract: "PIALEOS R3", sites: 62, aps: 124, tool: "Omada" },
  { contract: "PIALEOS RPS", sites: 33, aps: 99, tool: "Ruijie" },
  { contract: "PICS MUNI Bulacan", sites: 14, aps: 28, tool: "Omada" },
  { contract: "PICS MUNI Phase 2", sites: 81, aps: 243, tool: "Omada" },
  { contract: "PICS Muni Phase I - Aurora", sites: 6, aps: 12, tool: "Ruijie" },
  { contract: "PICS PP Additional Sites", sites: 17, aps: 34, tool: "Huawei" },
  { contract: "PICS PP Phase 2", sites: 89, aps: 267, tool: "Ruijie" },
  { contract: "PICS PP Phase 3", sites: 75, aps: 225, tool: "Ruijie" },
  { contract: "PICS Public Space", sites: 64, aps: 128, tool: "Ruijie" },
  { contract: "PICS Tourism", sites: 6, aps: 12, tool: "Ruijie" },
  { contract: "PROVINET", sites: 44, aps: 125, tool: "Ruijie" },
  { contract: "PROWIN", sites: 90, aps: 90, tool: "Meraki" },
  { contract: "S&D Last Mile", sites: 40, aps: 80, tool: "Ubiquiti Server" },
  { contract: "S&D LEOSAT Ops & Dev", sites: 8, aps: 8, tool: "Ruijie" },
  { contract: "S&D SUCS- Voucher", sites: 15, aps: 45, tool: "Ruijie" },
  { contract: "S&D Voucher", sites: 29, aps: 70, tool: "Ruijie" },
];

export function totals(rows: MonitoredContract[]) {
  return rows.reduce((t, r) => ({ contracts: t.contracts + 1, sites: t.sites + r.sites, aps: t.aps + r.aps }), {
    contracts: 0,
    sites: 0,
    aps: 0,
  });
}

/** Daily checklist (field guide hands-on, steps 1–3). */
export const DAILY_CHECKLIST: { title: string; text: string }[] = [
  { title: "Open the cloud tools", text: "Find each project's tool in the NOC File and log in from your own screen." },
  { title: "Check every site", text: "Online or offline, APs up, clients and data." },
  { title: "Mark online / offline", text: "In the Daily Monitoring sheet; for a down site, note the start of downtime." },
  { title: "Verify down sites", text: "Call the site coordinator to check power, equipment and cabling on site." },
  { title: "Open or update tickets", text: "One ticket per down site in this system; follow up with the contractor until it is back up." },
  { title: "Send the daily report", text: "Email and Viber: sites up/down per project, new and closed tickets, contractor promises." },
];

/** Monthly checklist (field guide hands-on, steps 4–6). */
export const MONTHLY_CHECKLIST: { title: string; text: string }[] = [
  { title: "Enter client data", text: "Unique users, total users and consumption per site in the client data sheet (your own tab)." },
  { title: "Check the declaration sheet", text: "Site code, name and project correct; add any missing site." },
  { title: "Find the sites in NMSv2 Ops", text: "Declared but not showing? Check the API with the contractor." },
  { title: "Compare the numbers", text: "Cloud tool vs gathered data vs NMSv2: they should match." },
  { title: "NOC report & SLA extension days", text: "Monthly uptime per site into the NOC report; the SLA tracker turns uptime below 95% into 6–30 extension days." },
];
