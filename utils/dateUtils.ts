
/**
 * Generates an array of academic year strings starting from a specific year up to a dynamic end.
 * Format: "2023/2024", "2024/2025", etc.
 */
export const generateAcademicYears = (startYear: number, count: number): string[] => {
  const years: string[] = [];
  for (let i = 0; i < count; i++) {
    const year = startYear + i;
    years.push(`${year}/${year + 1}`);
  }
  return years;
};

/**
 * Returns the current academic year based on the current date.
 * Transition logic: 
 * If we are in Month >= 8 (August/September start), the current year is the new one (e.g., Sept 2024 -> 2024/2025).
 * If we are in Month < 8 (Jan-July), we are in the second half of the previous year (e.g., Jan 2025 -> 2024/2025).
 */
export const getCurrentAcademicYear = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed: 0=Jan, 7=Aug

  // Traditional academic transition usually happens in August (7) or September (8)
  if (month < 7) {
    return `${year - 1}/${year}`;
  }
  return `${year}/${year + 1}`;
};

/**
 * Generates a dynamic list of years from a base launch year to a few years in the future.
 * Ensures the list grows automatically every year.
 */
export const getDynamicAcademicYearRange = (launchYear: number = 2023, futureBuffer: number = 2): string[] => {
  const currentSession = getCurrentAcademicYear();
  const currentStartYear = parseInt(currentSession.split('/')[0]);
  
  // Calculate how many years have passed since launch, plus the buffer
  const count = (currentStartYear - launchYear) + 1 + futureBuffer;
  
  return generateAcademicYears(launchYear, count);
};
