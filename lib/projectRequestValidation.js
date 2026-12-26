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
const statuses = [
  'Submitted',
  'Under Review',
  'Needs Clarification',
  'Quote Sent',
  'Quote Declined',
  'Quote Expired',
  'Paid and Ready to Start',
  'Accepted',
  'Rejected',
  'Refunded',
];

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
});

const quoteSchema = z.object({
  minPrice: z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER),
  maxPrice: z.number().finite().positive().max(Number.MAX_SAFE_INTEGER),
  finalPrice: z.number().finite().positive().max(Number.MAX_SAFE_INTEGER),
  deliveryDays: z.number().int().positive().max(3650).optional(),
  expectedEndDate: z.string().optional().refine((value) => value === undefined || isValidDate(value), 'Expected end date must be a valid date.'),
  message: z.string().trim().min(1).max(2000),
  validityDate: z.string().optional().refine((value) => value === undefined || isValidDate(value), 'Quote validity must be a valid date.'),
}).superRefine((quote, context) => {
  if (quote.minPrice > quote.maxPrice) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['maxPrice'], message: 'The maximum price must be greater than or equal to the minimum price.' });
  }
  if (quote.finalPrice < quote.minPrice || quote.finalPrice > quote.maxPrice) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['finalPrice'], message: 'The final price must be within the estimated price range.' });
  }
  if (Boolean(quote.deliveryDays) === Boolean(quote.expectedEndDate)) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['deliveryDays'], message: 'Provide either estimated delivery days or an expected end date.' });
  }
  if (quote.expectedEndDate && isValidDate(quote.expectedEndDate)) {
    const expectedEnd = new Date(`${quote.expectedEndDate}T00:00:00.000Z`);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (expectedEnd < today) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['expectedEndDate'], message: 'Expected end date cannot be in the past.' });
    }
  }
  if (quote.validityDate && isValidDate(quote.validityDate)) {
    const expiresAt = new Date(`${quote.validityDate}T23:59:59.999Z`);
    if (expiresAt.getTime() <= Date.now()) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['validityDate'], message: 'Quote validity must be today or a future date.' });
    }
  }
});

module.exports = { projectTypes, priorities, statuses, projectRequestSchema, quoteSchema, isValidDate };