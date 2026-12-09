import "./admin.css";

export const metadata = { title: "Admin · SLAY PLP AWARDS" };

export default function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="admin-root">{children}</div>;
}
