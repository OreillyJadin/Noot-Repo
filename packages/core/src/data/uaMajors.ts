// University of Alabama undergraduate majors (tracker ST1 / D3).
//
// SOURCE: UA Majors by Category (2026–27) workbook, "Majors" sheet.
// Artificial Intelligence source: https://catalog.ua.edu/programs/
// Degree variants are merged by name, keeping the first row's college and category.
// "Undeclared" is added by hand.
//
// Static on purpose: this changes once a year at most.
export interface Major {
  name: string;
  college: string;
  category: string;
}

export const UA_MAJORS: readonly Major[] = [
  { name: "Undeclared", college: "", category: "" },
  { name: "Accounting", college: "Business", category: "Business & Economics" },
  { name: "Addiction and Recovery", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Advertising", college: "Communication & Information Sciences", category: "Arts, Design & Media" },
  { name: "Aerospace Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "African American Studies", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "American Studies", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Anthropology", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Apparel and Textiles", college: "Human Environmental Sciences", category: "Arts, Design & Media" },
  { name: "Applied Liberal Arts and Sciences", college: "Arts & Sciences (New College)", category: "Social Sciences & Humanities" },
  { name: "Architectural Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Art History", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Artificial Intelligence", college: "Engineering", category: "Engineering & Computing" },
  { name: "Biology", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Business Cyber Security", college: "Business", category: "Business & Economics" },
  { name: "Business Statistics", college: "Business", category: "Business & Economics" },
  { name: "Chemical Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Chemistry", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Civil Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Collaborative Education Program", college: "Education", category: "Education" },
  { name: "Communication Studies", college: "Communication & Information Sciences", category: "Arts, Design & Media" },
  { name: "Computer Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Computer Science", college: "Engineering", category: "Engineering & Computing" },
  { name: "Construction Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Consumer Sciences", college: "Human Environmental Sciences", category: "Business & Economics" },
  { name: "Creative Media", college: "Communication & Information Sciences", category: "Arts, Design & Media" },
  { name: "Criminology & Criminal Justice", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Cyber Security", college: "Engineering", category: "Engineering & Computing" },
  { name: "Dance", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Data Science", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Early Childhood Education", college: "Human Environmental Sciences", category: "Education" },
  { name: "Economics", college: "Business", category: "Business & Economics" },
  { name: "Educational Neuroscience", college: "Education", category: "Education" },
  { name: "Electrical Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Elementary Education", college: "Education", category: "Education" },
  { name: "English", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Environmental Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Environmental Science", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Finance", college: "Business", category: "Business & Economics" },
  { name: "Food and Nutrition", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Foreign Languages and Literature", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "General Business", college: "Business", category: "Business & Economics" },
  { name: "Geography", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Geology", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Graphic Design", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "History", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Hospitality Management", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Human Development and Family Studies", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Human Environmental Sciences", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Informatics", college: "Communication & Information Sciences", category: "Engineering & Computing" },
  { name: "Interdisciplinary Studies", college: "Arts & Sciences (New College)", category: "Social Sciences & Humanities" },
  { name: "Interior Design", college: "Human Environmental Sciences", category: "Arts, Design & Media" },
  { name: "International Studies", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Kinesiology", college: "Education", category: "Health & Human Services" },
  { name: "Management", college: "Business", category: "Business & Economics" },
  { name: "Management Information Systems", college: "Business", category: "Business & Economics" },
  { name: "Manufacturing Systems Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Marine Science", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Marketing", college: "Business", category: "Business & Economics" },
  { name: "Mathematics", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Mechanical Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Metallurgical Engineering", college: "Engineering", category: "Engineering & Computing" },
  { name: "Microbiology", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Multiple Abilities Program", college: "Education", category: "Education" },
  { name: "Music", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Music (Arts Administration)", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Music Composition", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Music Education (Instrumental)", college: "Education", category: "Education" },
  { name: "Music Education (Vocal/Choral)", college: "Education", category: "Education" },
  { name: "Music Performance", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Music Theory", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Music Therapy", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Musical Audio Technology", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Neuroscience", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "News Media", college: "Communication & Information Sciences", category: "Arts, Design & Media" },
  { name: "Nursing", college: "Nursing", category: "Health & Human Services" },
  { name: "Nursing (RN to BSN)", college: "Nursing", category: "Health & Human Services" },
  { name: "Operations Management", college: "Business", category: "Business & Economics" },
  { name: "Philosophy", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Physics", college: "Arts & Sciences", category: "Natural Sciences & Math" },
  { name: "Political Science", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Psychology", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Public Health", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Public Relations", college: "Communication & Information Sciences", category: "Arts, Design & Media" },
  { name: "Real Estate", college: "Business", category: "Business & Economics" },
  { name: "Religious Studies", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Secondary Education", college: "Education", category: "Education" },
  { name: "Social Work", college: "Social Work", category: "Health & Human Services" },
  { name: "Spanish", college: "Arts & Sciences", category: "Social Sciences & Humanities" },
  { name: "Speech, Language, and Hearing Sciences", college: "Arts & Sciences", category: "Health & Human Services" },
  { name: "Sport Management", college: "Human Environmental Sciences", category: "Health & Human Services" },
  { name: "Studio Art", college: "Arts & Sciences", category: "Arts, Design & Media" },
  { name: "Theatre", college: "Arts & Sciences", category: "Arts, Design & Media" },
];

/**
 * Majors matching `query`, best first: names that start with it, then names with a word
 * that starts with it ("eng" → "English", then "Aerospace Engineering"), then any
 * substring match. Case-insensitive; a blank query returns nothing.
 */
export function searchMajors(query: string, limit = 8): Major[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (name: string): number => {
    const n = name.toLowerCase();
    if (n.startsWith(q)) return 0;
    if (n.split(/[\s(/-]+/).some((w) => w.startsWith(q))) return 1;
    return n.includes(q) ? 2 : -1;
  };
  return UA_MAJORS.map((m) => ({ m, r: rank(m.name) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.m.name.localeCompare(b.m.name))
    .slice(0, limit)
    .map((x) => x.m);
}
