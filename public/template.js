export const fields = [
  { key: 'goals', title: 'Application goals', hint: 'Target degree, programs, or intake. What does the student want to pursue?' },
  { key: 'progress', title: 'Application progress', hint: 'Which records or materials have been received, submitted, or confirmed?' },
  { key: 'questions', title: 'Open questions & deadlines', hint: 'What is still unclear? Record dates only when they are known.' },
  { key: 'followUp', title: 'Agreed follow-up', hint: 'What will happen next? Add an owner or date if agreed.' },
];

export const categories = [
  { key: 'confirmed', title: 'Confirmed details' },
  { key: 'pending', title: 'Needs confirmation' },
  { key: 'action', title: 'Next steps' },
];

export const emptyNotes = () => Object.fromEntries(fields.map(({ key }) => [key, '']));
