import { supabase } from "./lib/supabaseClient";

export async function testDatabase() {
  console.log("Testing Supabase connection...");

  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .limit(5);

  if (error) {
    console.error("Supabase error:", error.message);
    return;
  }

  console.log("Database connected successfully!");
  console.log("Profiles:", data);
}