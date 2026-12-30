import { Loader2Icon } from "lucide-react";

export default function OnboardingLoading() {
  return (
    <div className="flex justify-center items-center flex-col h-screen gap-4">
      <h1 className="text-3xl md:text-4xl">Creating your account...</h1>
      <Loader2Icon className="animate-spin size-16 text-muted-foreground" />
      <p className="text-sm text-muted-foreground">
        This usually takes a few seconds.
      </p>
    </div>
  );
}
