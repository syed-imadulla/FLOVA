import { useNavigate } from "react-router-dom";
import { useSession } from "../auth/useSession";
import { Button, Card } from "../ui/kit";

export function NotFoundScreen() {
  const navigate = useNavigate();
  const { session } = useSession();

  return (
    <div className="min-h-dvh bg-[#FAF7F2] text-ink flex items-center justify-center px-4">
      <Card className="w-full max-w-md p-6 text-center space-y-4">
        <h1 className="text-xl font-extrabold text-ink">Page not found</h1>
        <p className="text-sm text-ink-soft">
          This page does not exist. Your money data is safe.
        </p>
        <Button
          onClick={() => navigate(session ? "/app" : "/", { replace: true })}
          className="w-full"
        >
          Go to home
        </Button>
      </Card>
    </div>
  );
}
