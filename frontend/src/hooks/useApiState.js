import { useState, useMemo } from "react";

export default function useApiState() {
  const [adminToken, setAdminToken] = useState("");
  const [studentToken, setStudentToken] = useState("");
  const [enrolleeData, setEnrolleeData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [canEnroll, setCanEnroll] = useState(false);

  const baseUrl = useMemo(
    () => import.meta.env.VITE_API_BASE || "http://localhost:5000",
    []
  );

  const request = async (path, { method = "GET", body, token, isForm = false } = {}) => {
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const headers = {};
      if (!isForm) headers["Content-Type"] = "application/json";
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: isForm ? body : body ? JSON.stringify(body) : undefined,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || res.statusText);
      }
      setResult(data);
      return data;
    } catch (err) {
      setError(err.message || "Request failed");
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return {
    adminToken,
    setAdminToken,
    studentToken,
    setStudentToken,
    enrolleeData,
    setEnrolleeData,
    loading,
    error,
    result,
    request,
    canEnroll,
    setCanEnroll,
  };
}

