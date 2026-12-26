// Pure provider timestamp normalization shared by browser and push worker.
export function stripHallucinatedTimestamps(text: string): string {
    return text
        .replace(/[（(]\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}(?::\d{2})?(?:\s+[^)）]*)?[)）]\s*/g, "")
        .replace(/\(system\s*time\s*[:：][^)]*\)\s*/gi, "");
}

