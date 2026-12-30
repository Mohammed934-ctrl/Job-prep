"use server";

import { getcurrentUser } from "@/lib/getCurrentUser";

export async function hasCurrentProfile() {
  const { user } = await getcurrentUser({ allData: true });
  return user != null;
}
