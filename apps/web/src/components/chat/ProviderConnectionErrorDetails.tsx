import type { OrchestrationV2ProviderRetry } from "@t3tools/contracts/orchestrationV2";
import { T, Var } from "gt-react";

export function ProviderConnectionErrorDetails({
  description,
  message,
  retry,
}: {
  description: string;
  message: string;
  retry?: OrchestrationV2ProviderRetry | undefined;
}) {
  return (
    <div className="space-y-1">
      <p>{description}</p>
      <details>
        <summary className="cursor-pointer text-xs underline-offset-4 hover:underline">
          <T>Technical details</T>
        </summary>
        <p className="mt-1 whitespace-pre-wrap break-words text-xs">{message}</p>
        {retry ? (
          <p className="mt-1 text-xs">
            <T>
              Retries:{" "}
              <Var>
                {retry.maxAttempts === null
                  ? retry.attempt
                  : `${retry.attempt}/${retry.maxAttempts}`}
              </Var>
            </T>
          </p>
        ) : null}
      </details>
    </div>
  );
}
