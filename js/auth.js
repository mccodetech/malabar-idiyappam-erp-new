import { supabase } from "./supabase.js";
import { showToast } from "./utils.js";

let currentUserProfile = null;

export function getCurrentProfile() {
  return currentUserProfile;
}

export function initAuth(onAuthenticated) {
  const loginForm = document.getElementById("login-form");
  const forgotBtn = document.getElementById("forgot-password-btn");
  const logoutBtn = document.getElementById("logout-btn");

  supabase.auth.getSession().then(async ({ data: { session } }) => {
    if (session?.user) {
      const profile = await fetchUserProfile(session.user.id);
      if (profile && profile.is_active) {
        currentUserProfile = profile;
        onAuthenticated(session, profile);
      } else {
        await supabase.auth.signOut();
        showToast("Your user account is inactive or lacks a profile.", "error");
      }
    }
  });

  loginForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    const submitBtn = document.getElementById("login-submit-btn");

    submitBtn.disabled = true;
    submitBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Signing in...`;

    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;

      const profile = await fetchUserProfile(data.user.id);
      if (!profile || !profile.is_active) {
        await supabase.auth.signOut();
        throw new Error("Account disabled or missing permissions. Contact Admin.");
      }

      currentUserProfile = profile;
      showToast(`Welcome back, ${profile.full_name}`, "success");
      onAuthenticated(data.session, profile);
    } catch (err) {
      showToast(err.message || "Login failed", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<i class="fa-solid fa-right-to-bracket"></i> Sign In`;
    }
  });

  forgotBtn?.addEventListener("click", async () => {
    const email = document.getElementById("login-email").value.trim();
    if (!email) {
      showToast("Enter your email address first to receive a password reset link.", "warning");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin
    });
    if (error) {
      showToast(error.message, "error");
    } else {
      showToast("Password reset email sent! Check your inbox.", "success");
    }
  });

  logoutBtn?.addEventListener("click", async () => {
    if (!confirm("Are you sure you want to logout?")) return;
    await supabase.auth.signOut();
    currentUserProfile = null;
    document.getElementById("app-screen").style.display = "none";
    document.getElementById("auth-screen").style.display = "flex";
    showToast("Logged out successfully", "info");
  });
}

async function fetchUserProfile(userId) {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("user_id", userId)
    .single();

  if (error) {
    console.error("Profile fetch error:", error);
    return null;
  }
  return data;
}

export function enforceRolePermissions(role) {
  if (role === "viewer") {
    document.querySelectorAll(".staff-write-only").forEach((el) => {
      el.style.display = "none";
    });
  }
}
