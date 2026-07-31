import type { TodayJob } from "./today.types";

// POST-MAPPER fixtures: already in the screens' own shapes, imported by STORIES ONLY.
//
// A wire-shaped fixture would need the mapper to run to be useful, which makes a story depend on
// the transport layer it is supposed to be independent of. These describe what the screen renders,
// nothing else.

export const oneActiveJob: TodayJob[] = [
  {
    id: "job-ac-service",
    state: "ASSIGNED",
    serviceName: "AC service & deep clean",
    addressLine: "Flat 12, Lotus Enclave, Kondapur",
    customerName: "Ramesh Kumar",
    scheduledLabel: "9:30 AM",
    isCompleted: false,
  },
];

export const severalActiveJobs: TodayJob[] = [
  ...oneActiveJob,
  {
    id: "job-fridge-repair",
    state: "EN_ROUTE",
    serviceName: "Refrigerator repair",
    addressLine: "12-3-45, Nallakunta",
    customerName: "Priya Reddy",
    scheduledLabel: "11:00 AM",
    isCompleted: false,
  },
  {
    id: "job-tap-repair",
    state: "IN_PROGRESS",
    serviceName: "Tap & mixer repair",
    addressLine: "Plot 9, Jubilee Hills",
    customerName: "Anil Varma",
    scheduledLabel: "1:15 PM",
    isCompleted: false,
  },
];

export const completedTodayJobs: TodayJob[] = [
  {
    id: "job-geyser-install",
    state: "COMPLETED",
    serviceName: "Geyser installation",
    addressLine: "Flat 4, Sri Sai Residency, Miyapur",
    customerName: "Lakshmi Devi",
    scheduledLabel: "7:45 AM",
    isCompleted: true,
  },
];

/** Every field long enough to prove the row survives without breaking layout — no clamp today, but
 *  the names still have to fit an address-and-schedule row without wrapping the card taller. */
export const longNameJob: TodayJob[] = [
  {
    id: "job-long-names",
    state: "ARRIVED",
    serviceName: "Full home deep cleaning with kitchen degreasing and bathroom descaling",
    addressLine:
      "Flat 1204, Tower B, Prestige Lakeside Habitat, Whitefield Main Road, Bengaluru, 560066",
    customerName: "Venkata Narasimha Rao Chalasani",
    scheduledLabel: "3:00 PM",
    isCompleted: false,
  },
];
