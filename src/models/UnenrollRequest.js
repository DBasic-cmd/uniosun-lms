const mongoose = require('mongoose');
const { tenantScopePlugin } = require('./tenantContext');

// A student's request to leave a course. A school admin approves or rejects it;
// the student stays enrolled until it is approved.
const unenrollRequestSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  reason: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  adminNote: { type: String, trim: true, maxlength: 1000, default: '' },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  decidedAt: { type: Date },
}, { timestamps: true });

// Only one open request per student and course.
unenrollRequestSchema.index(
  { student: 1, course: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);

tenantScopePlugin(unenrollRequestSchema);

module.exports = mongoose.models.UnenrollRequest || mongoose.model('UnenrollRequest', unenrollRequestSchema);
