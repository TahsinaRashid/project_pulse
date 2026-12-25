const { z } = require('zod');

const projectTypes = [
  'Web Application',
  'Mobile App',
  'Desktop Software',
  'E-commerce',
  'ERP/Management System',
  'API/Backend Service',
  'Data/AI Project',
  'Other',
];

const priorities = ['Must Have', 'Should Have', 'Nice to Have'];
const statuses = ['Submitted', 'Under Review', 'Needs Clarification', 'Accepted', 'Rejected'];

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const requirementSchema = z.object({
  title: z.string().trim().min(1).max(160),
  details: z.string().trim().min(1).max(2000),
  priority: z.enum(priorities),
});

const projectRequestSchema = z.object({
  title: z.string().trim().min(1).max(160),
  projectType: z.enum(projectTypes),
  description: z.string().trim().min(1).max(6000),
  requirements: z.array(requirementSchema).min(1).max(50),
  expectedDeadline: z.string().refine(isValidDate, 'Expected deadline must be a valid date.'),
  budgetRange: z.string().trim().max(160).optional().or(z.literal('')),
});

module.exports = { projectTypes, priorities, statuses, projectRequestSchema, isValidDate };