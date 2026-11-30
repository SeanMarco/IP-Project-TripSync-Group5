const SUPABASE_URL = "https://pseewchrytzzlvawwqzw.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable__cHbj5sVoIqS4IyejzKEiw_z9mvK1Qp";
const GEOAPIFY_MAP_KEY = "bbd7343844714597a33280406d3067b8";
const OAUTH_PROVIDERS = [];

const AUTH_LINK = new URLSearchParams(location.hash.slice(1) || location.search);

const rememberStorage = {
  getItem: (key) => localStorage.getItem(key) ?? sessionStorage.getItem(key),
  setItem: (key, value) => {
    const keep = localStorage.getItem("ts-remember") !== "0";
    (keep ? localStorage : sessionStorage).setItem(key, value);
    (keep ? sessionStorage : localStorage).removeItem(key);
  },
  removeItem: (key) => {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  }
};

const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { storage: rememberStorage }
});
