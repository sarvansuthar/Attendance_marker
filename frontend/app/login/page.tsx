import { LoginForm } from "@/components/login-form";
import { currentUser } from "@/lib/auth";
import { redirect } from "next/navigation";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  if (!params.next) {
    const user = await currentUser();
    if (user) redirect(user.role === "ADMIN" ? "/admin" : "/student");
  }
  return <LoginForm nextPath={params.next ?? ""} />;
}
