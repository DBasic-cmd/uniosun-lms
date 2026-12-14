const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const UnenrollRequest = require('../models/UnenrollRequest');
const Course = require('../models/Course');
const User = require('../models/User');
const { protect, isAdmin } = require('../middleware/authMiddleware');
const { notifyUnenrollDecision, safely } = require('../services/notifications');

/**
 * @swagger
 * tags:
 *   - name: Unenroll Requests
 *     description: Students ask to leave a course; school admins approve or reject
 */

const isStudent = (req, res, next) => {
  if (req.user?.role === 'student') return next();
  return res.status(403).json({ error: 'Only students can request to unenroll.' });
};

function formatRequest(request) {
  const student = request.student && typeof request.student === 'object' ? request.student : null;
  const course = request.course && typeof request.course === 'object' ? request.course : null;
  return {
    id: request._id,
    status: request.status,
    reason: request.reason,
    adminNote: request.adminNote || '',
    createdAt: request.createdAt,
    decidedAt: request.decidedAt || null,
    courseId: course?._id || request.course,
    courseCode: course?.courseCode || '',
    courseTitle: course?.title || '',
    studentId: student?._id || request.student,
    studentName: student?.name || '',
    studentIdentifier: student?.identifier || '',
    studentEmail: student?.email || '',
    studentDepartment: student?.department || '',
  };
}

/**
 * @swagger
 * /api/unenroll-requests:
 *   post:
 *     summary: Student asks to leave a course they are enrolled in, giving a reason
 *     tags: [Unenroll Requests]
 *     security:
 *       - bearerAuth: []
 */
router.post('/', protect, isStudent, async (req, res) => {
  try {
    const { courseId } = req.body;
    const reason = String(req.body.reason || '').trim();

    if (!mongoose.Types.ObjectId.isValid(courseId)) {
      return res.status(400).json({ error: 'Choose a course to unenroll from.' });
    }
    if (reason.length < 10) {
      return res.status(400).json({ error: 'Please give a reason of at least 10 characters.' });
    }
    if (reason.length > 1000) {
      return res.status(400).json({ error: 'Please keep the reason under 1000 characters.' });
    }

    const course = await Course.findById(courseId).select('courseCode title');
    if (!course) return res.status(404).json({ error: 'Course not found.' });

    const student = await User.findById(req.user._id).select('enrolledCourses');
    const enrolled = (student?.enrolledCourses || []).some((id) => String(id) === String(course._id));
    if (!enrolled) {
      return res.status(400).json({ error: 'You are not enrolled in this course.' });
    }

    if (await UnenrollRequest.exists({ student: req.user._id, course: course._id, status: 'pending' })) {
      return res.status(409).json({ error: 'You already have a pending request for this course.' });
    }

    const request = await UnenrollRequest.create({ student: req.user._id, course: course._id, reason });
    request.course = course;
    res.status(201).json({
      success: true,
      message: 'Request sent. You stay enrolled until the school admin approves it.',
      request: formatRequest(request),
    });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ error: 'You already have a pending request for this course.' });
    }
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/unenroll-requests/mine:
 *   get:
 *     summary: The signed-in student's unenroll requests, newest first
 *     tags: [Unenroll Requests]
 *     security:
 *       - bearerAuth: []
 */
router.get('/mine', protect, isStudent, async (req, res) => {
  try {
    const requests = await UnenrollRequest.find({ student: req.user._id })
      .populate('course', 'courseCode title')
      .sort({ createdAt: -1 });
    res.json({ success: true, requests: requests.map(formatRequest) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/unenroll-requests:
 *   get:
 *     summary: Admin lists the institution's unenroll requests (optional ?status=pending|approved|rejected)
 *     tags: [Unenroll Requests]
 *     security:
 *       - bearerAuth: []
 */
router.get('/', protect, isAdmin, async (req, res) => {
  try {
    const filter = {};
    if (['pending', 'approved', 'rejected'].includes(req.query.status)) {
      filter.status = req.query.status;
    }
    const requests = await UnenrollRequest.find(filter)
      .populate('student', 'name identifier email department')
      .populate('course', 'courseCode title')
      .sort({ createdAt: -1 })
      .limit(500);
    const pendingCount = await UnenrollRequest.countDocuments({ status: 'pending' });
    res.json({ success: true, requests: requests.map(formatRequest), pendingCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * @swagger
 * /api/unenroll-requests/{id}:
 *   patch:
 *     summary: Admin approves or rejects a pending request. Body { decision: "approve" | "reject", note }
 *     tags: [Unenroll Requests]
 *     security:
 *       - bearerAuth: []
 */
router.patch('/:id', protect, isAdmin, async (req, res) => {
  try {
    const { decision } = req.body;
    const note = String(req.body.note || '').trim();

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ error: 'Request not found.' });
    }
    if (!['approve', 'reject'].includes(decision)) {
      return res.status(400).json({ error: 'Decision must be approve or reject.' });
    }
    if (note.length > 1000) {
      return res.status(400).json({ error: 'Please keep the note under 1000 characters.' });
    }

    // Only a pending request can be decided, so two admins can't decide it twice.
    const request = await UnenrollRequest.findOneAndUpdate(
      { _id: req.params.id, status: 'pending' },
      {
        status: decision === 'approve' ? 'approved' : 'rejected',
        adminNote: note,
        decidedBy: req.user._id,
        decidedAt: new Date(),
      },
      { returnDocument: 'after' }
    );
    if (!request) {
      const exists = await UnenrollRequest.exists({ _id: req.params.id });
      return exists
        ? res.status(409).json({ error: 'This request has already been decided.' })
        : res.status(404).json({ error: 'Request not found.' });
    }

    if (request.status === 'approved') {
      // Submissions and grades are kept; the student just leaves the course.
      await User.updateOne({ _id: request.student }, { $pull: { enrolledCourses: request.course } });
    }

    const course = await Course.findById(request.course).select('courseCode title');
    await safely(() => notifyUnenrollDecision({ request, course }));

    await request.populate([
      { path: 'student', select: 'name identifier email department' },
      { path: 'course', select: 'courseCode title' },
    ]);
    res.json({
      success: true,
      message: request.status === 'approved'
        ? 'Request approved. The student has been removed from the course.'
        : 'Request rejected. The student stays enrolled.',
      request: formatRequest(request),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
