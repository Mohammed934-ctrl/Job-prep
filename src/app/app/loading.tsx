import { Loader2Icon } from "lucide-react";

export default function AppLoading() {
  return (
    <div className="h-screen flex flex-col items-center justify-center gap-3">
      <Loader2Icon className="size-12 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">Loading dashboard...</p>
    </div>
  );
}
