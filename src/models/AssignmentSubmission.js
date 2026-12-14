const mongoose = require('mongoose');
const { tenantScopePlugin } = require('./tenantContext');

const submissionSchema = new mongoose.Schema({
  assignment: { type: mongoose.Schema.Types.ObjectId, ref: 'Assignment', required: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // Used for individual assignments
  group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group' },     // Used for group assignments
  // Which of these is required depends on the assignment's submissionType.
  fileUrl: { type: String, default: '' },
  textAnswer: { type: String, default: '', maxlength: 20000 },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // Submitting individual user
  score: { type: Number },
  feedback: { type: String },
  submittedAt: { type: Date, default: Date.now }
}, { timestamps: true });

tenantScopePlugin(submissionSchema);

module.exports = mongoose.models.AssignmentSubmission || mongoose.model('AssignmentSubmission', submissionSchema);
