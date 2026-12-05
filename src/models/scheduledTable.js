const mongoose = require('mongoose');

const participantSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    status: { type: String, enum: ['sending', 'pending', 'yes', 'no', 'failed'], required: true },
}, { _id: false });

const scheduledTableSchema = new mongoose.Schema({
    _id: { type: String, required: true },
    masterId: { type: String, required: true },
    name: { type: String, required: true },
    system: { type: String, required: true },
    startsAt: { type: Date, required: true },
    participants: { type: [participantSchema], required: true },
    panelChannelId: String,
    panelMessageId: String,
    panelAttachmentId: String,
}, { versionKey: false });

module.exports = mongoose.model('ScheduledTable', scheduledTableSchema);
