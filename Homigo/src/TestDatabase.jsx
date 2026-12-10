import { useState } from "react";
import { testDatabase } from "./testSupabase";

export default function TestDatabase() {
  const [result, setResult] = useState("Not tested");

  async function handleTest() {
    setResult("Testing...");

    try {
      await testDatabase();
      setResult("Test completed. Check browser console.");
    } catch (error) {
      console.error(error);
      setResult("Something went wrong. Check console.");
    }
  }

  return (
    <div style={{ padding: "30px" }}>
      <h2>LocalEase Database Test</h2>
      <button onClick={handleTest}>
        Test Database
      </button>
      <p>{result}</p>
    </div>
  );
}