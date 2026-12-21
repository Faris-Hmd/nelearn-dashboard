import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function studentIdToEmail(studentId: string): string {
  const slug = studentId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) throw new Error("Invalid student_id");
  return `${slug}@students.nelearn.edu`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Missing authorization header" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) return json({ error: "Unauthorized" }, 401);

    const { data: adminRow } = await adminClient
      .from("admins")
      .select("auth_user_id")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    const body = await req.json();
    const action = String(body?.action ?? "assign");

    // Student actions: allowed for Admin OR active Cohort Leader (scoped to own cohort)
    if (action === "create_student" || action === "reset_student_password") {
      let leaderCohort: { department_id: number; semester: number } | null = null;
      if (!adminRow) {
        const { data: leaderRow } = await adminClient
          .from("cohort_leaders")
          .select("cohort_id, cohorts(department_id, semester)")
          .eq("auth_user_id", user.id)
          .eq("is_active", true)
          .maybeSingle();
        const c = (leaderRow as unknown as { cohorts: { department_id: number; semester: number } | null } | null)?.cohorts;
        if (!c) return json({ error: "Forbidden: admin or cohort leader access required" }, 403);
        leaderCohort = c;
      }

      if (action === "create_student") {
        const studentId = String(body?.student_id ?? "").trim();
        const fullName = String(body?.full_name ?? "").trim();
        const googleEmail = body?.google_email ? String(body.google_email).trim().toLowerCase() : null;
        const entryYear = Number(body?.entry_year) || new Date().getFullYear();
        const subgroupId = body?.subgroup_id ? Number(body.subgroup_id) : null;
        const deptId = leaderCohort ? leaderCohort.department_id : Number(body?.department_id);
        const semester = leaderCohort ? leaderCohort.semester : Number(body?.semester);
        const password = String(body?.password ?? "").trim() || studentId;

        if (!studentId || !fullName || !deptId || !semester) {
          return json({ error: "student_id, full_name, department_id, and semester are required" }, 400);
        }
        if (password.length < 6) {
          return json({ error: "Password must be at least 6 characters" }, 400);
        }

        const email = studentIdToEmail(studentId);
        const { data: authData, error: createErr } = await adminClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          app_metadata: { role: "student", student_id: studentId },
        });
        if (createErr || !authData?.user) {
          return json({ error: createErr?.message ?? "Failed to create student login" }, 400);
        }

        const { data: studentRow, error: dbErr } = await adminClient
          .from("students")
          .insert({
            student_id: studentId,
            auth_user_id: authData.user.id,
            full_name: fullName,
            google_email: googleEmail,
            department_id: deptId,
            semester,
            entry_year: entryYear,
            subgroup_id: subgroupId,
            status: "active",
          })
          .select("*")
          .single();

        if (dbErr) {
          await adminClient.auth.admin.deleteUser(authData.user.id);
          return json({ error: dbErr.message }, 400);
        }

        return json({ student: studentRow, login_email: email });
      }

      if (action === "reset_student_password") {
        const studentId = String(body?.student_id ?? "").trim();
        const newPassword = String(body?.new_password ?? "").trim();
        if (!studentId || newPassword.length < 6) {
          return json({ error: "student_id and new_password (min 6 chars) are required" }, 400);
        }

        const { data: st } = await adminClient
          .from("students")
          .select("student_id, auth_user_id, department_id, semester")
          .eq("student_id", studentId)
          .maybeSingle();

        if (!st) return json({ error: "Student not found" }, 404);
        if (
          leaderCohort &&
          (Number(st.department_id) !== Number(leaderCohort.department_id) ||
            Number(st.semester) !== Number(leaderCohort.semester))
        ) {
          return json({ error: "Forbidden: student is not in your cohort" }, 403);
        }

        if (st.auth_user_id) {
          const { error: pwErr } = await adminClient.auth.admin.updateUserById(st.auth_user_id, {
            password: newPassword,
          });
          if (pwErr) return json({ error: pwErr.message }, 400);
          return json({ ok: true, student_id: studentId, created_auth: false });
        }

        // Student didn't have a login yet — create and link one now
        const email = studentIdToEmail(studentId);
        const { data: authData, error: createErr } = await adminClient.auth.admin.createUser({
          email,
          password: newPassword,
          email_confirm: true,
          app_metadata: { role: "student", student_id: studentId },
        });
        if (createErr || !authData?.user) {
          return json({ error: createErr?.message ?? "Failed to create student login" }, 400);
        }

        const { error: linkErr } = await adminClient
          .from("students")
          .update({ auth_user_id: authData.user.id })
          .eq("student_id", studentId);
        if (linkErr) {
          await adminClient.auth.admin.deleteUser(authData.user.id);
          return json({ error: linkErr.message }, 400);
        }

        return json({ ok: true, student_id: studentId, created_auth: true });
      }
    }

    // All remaining leader management actions are Admin-only
    if (!adminRow) return json({ error: "Forbidden: admin access required" }, 403);

    if (action === "assign") {
      const cohortId = Number(body?.cohort_id);
      const studentId = body?.student_id ? String(body.student_id).trim() : null;
      let fullName = String(body?.full_name ?? "").trim();
      const rawEmail = String(body?.email ?? "").trim().toLowerCase();
      const rawLogin = rawEmail || (studentId ? studentId.toLowerCase() : "");
      const email = rawLogin.includes("@")
        ? rawLogin
        : rawLogin
          ? `${rawLogin.replace(/\s+/g, "-").replace(/[^a-z0-9._+-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "")}@nelearn.edu`
          : "";
      const password = String(body?.password ?? "");

      if (!cohortId || !email || password.length < 6) {
        return json({ error: "cohort_id, student_id (or login ID), and password (min 6 chars) are required" }, 400);
      }

      if (studentId && !fullName) {
        const { data: st } = await adminClient
          .from("students")
          .select("full_name")
          .eq("student_id", studentId)
          .maybeSingle();
        if (st?.full_name) fullName = st.full_name;
      }

      if (!fullName) {
        return json({ error: "full_name is required" }, 400);
      }

      const { data: authData, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { role: "cohort_leader", cohort_id: cohortId },
      });

      if (createErr || !authData?.user) {
        return json({ error: createErr?.message ?? "Failed to create leader login" }, 400);
      }

      const now = new Date().toISOString();

      await adminClient
        .from("cohort_leaders")
        .update({ is_active: false, ended_at: now })
        .eq("cohort_id", cohortId)
        .eq("is_active", true);

      const { data: leaderRow, error: dbErr } = await adminClient
        .from("cohort_leaders")
        .insert({
          cohort_id: cohortId,
          auth_user_id: authData.user.id,
          student_id: studentId,
          full_name: fullName,
          email,
          is_active: true,
          assigned_at: now,
          assigned_by: user.id,
        })
        .select("*")
        .single();

      if (dbErr) {
        await adminClient.auth.admin.deleteUser(authData.user.id);
        return json({ error: dbErr.message }, 400);
      }

      return json({ leader: leaderRow });
    }

    if (action === "remove") {
      const leaderId = Number(body?.leader_id);
      if (!leaderId) return json({ error: "leader_id is required" }, 400);
      const { error } = await adminClient
        .from("cohort_leaders")
        .update({ is_active: false, ended_at: new Date().toISOString() })
        .eq("id", leaderId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (action === "reset_password") {
      const leaderId = Number(body?.leader_id);
      const newPassword = String(body?.new_password ?? "");
      if (!leaderId || newPassword.length < 6) {
        return json({ error: "leader_id and new_password (min 6 chars) are required" }, 400);
      }
      const { data: leader } = await adminClient
        .from("cohort_leaders")
        .select("auth_user_id")
        .eq("id", leaderId)
        .maybeSingle();
      if (!leader?.auth_user_id) return json({ error: "Leader not found" }, 404);
      const { error } = await adminClient.auth.admin.updateUserById(leader.auth_user_id, {
        password: newPassword,
      });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Internal error" }, 500);
  }
});
