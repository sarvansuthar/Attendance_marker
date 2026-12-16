import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";

export default async function HomePage() {
  const user = await currentUser();
  redirect(user ? (user.role === "ADMIN" ? "/admin" : "/student") : "/login");
}
