import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import HarmonyReport from "@/components/harmony/HarmonyReport";
import type { HarmonyProfile } from "@/lib/api";

const profile = {
  id: "profile-1",
  userId: "user-1",
  assessmentKey: "harmony",
  assessmentVersion: "1",
  dimensionScores: {
    pace_orientation: 0,
    structure_preference: 0,
    interaction_mode: 0,
    feedback_orientation: 0,
  },
  dimensionBands: {
    pace_orientation: "",
    structure_preference: "",
    interaction_mode: "",
    feedback_orientation: "",
  },
  archetype: "Architect",
  report: {
    archetype: "Architect",
    summary: "A thoughtful planner.",
    dimensionSummary: {},
    strengths: [],
    challenges: [],
    collaborationStyle: [],
    idealTeamRoles: [],
    do: [],
    dont: [],
    generatedAt: "",
  },
  completedAt: "2026-01-01",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
} as HarmonyProfile;

describe("HarmonyReport", () => {
  it("renders a readable retake button and invokes the retake action", () => {
    const onRetake = vi.fn();

    render(<HarmonyReport profile={profile} onRetake={onRetake} />);

    const button = screen.getByRole("button", {
      name: /retake assessment/i,
    });

    expect(button).toHaveClass(
      "bg-white",
      "text-gray-900",
      "hover:bg-gray-100",
    );

    expect(button).toBeEnabled();

    fireEvent.click(button);

    expect(onRetake).toHaveBeenCalledTimes(1);
  });
});