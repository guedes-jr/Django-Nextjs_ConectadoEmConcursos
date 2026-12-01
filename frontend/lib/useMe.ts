"use client";

import { useCallback, useEffect, useState } from "react";
import { http } from "@/lib/http";

export type Me = {
  id: number;
  is_staff: boolean;
  email: string;
  username: string;
  first_name?: string | null;
  last_name?: string | null;
  avatar?: string | null;
  social_avatar?: string | null;
  avatar_preset: string;
  use_preset_as_profile: boolean;
  onboarding_completed: boolean;
  phone: string;
  state: string;
  city: string;
  profession: string;
  target_role: string;
  study_hours_per_day: number;
  disciplines: string[];
  is_public: boolean;
  show_in_ranking: boolean;
};

type UseMeResult = {
  me: Me | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  refresh: () => Promise<void>;
};

export function useMe(): UseMeResult {
  const [me, setMe] = useState<Me | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await http.get<Me>("/api/me/");
      setMe(res.data);
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        setMe(null);
      } else {
        console.error("useMe error:", err);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    window.addEventListener("profile-updated", refresh);
    return () => window.removeEventListener("profile-updated", refresh);
  }, [refresh]);

  return {
    me,
    isLoading,
    isAuthenticated: !isLoading && me !== null,
    refresh,
  };
}
