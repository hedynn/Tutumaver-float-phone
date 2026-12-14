"use client";

import { useEffect } from "react";
import { startLetters } from "@/lib/time-letters-service";

export function TimeLettersBootstrap() {
    useEffect(startLetters, []);
    return null;
}
