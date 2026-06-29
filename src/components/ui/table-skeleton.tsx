import { Skeleton } from "./skeleton";
import { Card, CardContent } from "./card";

interface TableSkeletonProps {
  columns?: number;
  rows?: number;
}

export function TableSkeleton({ columns = 5, rows = 8 }: TableSkeletonProps) {
  return (
    <Card>
      <CardContent className="p-0">
        <div className="w-full">
          <div className="border-b bg-muted/50 px-2 py-1 flex gap-4">
            {Array.from({ length: columns }).map((_, i) => (
              <Skeleton
                key={i}
                className="h-3.5 flex-1"
                style={{ maxWidth: i === 0 ? "40%" : undefined }}
              />
            ))}
          </div>
          <div className="divide-y">
            {Array.from({ length: rows }).map((_, row) => (
              <div
                key={row}
                className={`flex gap-4 px-2 py-1.5 ${row % 2 === 1 ? "bg-muted/20" : ""}`}
              >
                {Array.from({ length: columns }).map((_, col) => (
                  <Skeleton
                    key={col}
                    className="h-3 flex-1"
                    style={{
                      opacity: col === 0 ? 0.7 : 0.4,
                      maxWidth: col === 0 ? "40%" : col === columns - 1 ? "8%" : undefined,
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
