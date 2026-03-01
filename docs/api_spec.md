
# UniFlow SIS - API Specification (v1)

Base URL: `/api/v1`

## Authentication

### Login
`POST /auth/login`
- **Body**: `{ "email": "user@uni.edu", "password": "..." }`
- **Response**: `{ "access": "jwt_token", "refresh": "jwt_token", "user": { ... } }`

### Biometric Login Challenge
`POST /auth/biometric/challenge`
- **Body**: `{ "email": "user@uni.edu" }`
- **Response**: `{ "challenge": "random_string_for_device_signing" }`

### Biometric Login Verify
`POST /auth/biometric/verify`
- **Body**: `{ "email": "...", "signature": "...", "credentialId": "..." }`
- **Response**: `{ "access": "jwt_token", ... }`

---

## Students

### Get Profile
`GET /users/me`
- **Headers**: `Authorization: Bearer <token>`
- **Response**: `{ "id": "...", "name": "...", "role": "STUDENT", "profile": { "gpa": 3.8, ... } }`

### Course Registration
`POST /registrations`
- **Body**: `{ "course_offering_ids": ["uuid1", "uuid2"] }`
- **Description**: Registers logged-in student for selected courses. Validates credits and prerequisites.

---

## Academics (Lecturers/HOD)

### Get Assigned Courses
`GET /courses/teaching`
- **Response**: `[ { "id": "...", "course_code": "CS101", "enrolled_count": 45, ... } ]`

### Upload Results
`POST /results/upload`
- **Body**: `{ "course_offering_id": "uuid", "results": [ { "student_id": "S101", "score": 85, "grade": "A" }, ... ] }`
- **Description**: Creates or updates Draft results.

### Submit Results for Approval
`POST /results/submit`
- **Body**: `{ "course_offering_id": "uuid" }`
- **Description**: Changes status from DRAFT to SUBMITTED. Notifies HOD.

### Approve Results (HOD)
`POST /results/approve`
- **Body**: `{ "batch_id": "..." }`
- **Description**: Changes status to APPROVED.

### Publish Results (Registrar)
`POST /results/publish`
- **Body**: `{ "batch_id": "..." }`
- **Description**: Changes status to PUBLISHED. Visible to students.

---

## Attendance

### Mark Attendance
`POST /attendance`
- **Body**: 
```json
{
  "course_offering_id": "uuid",
  "date": "2023-10-25",
  "records": [
    { "student_id": "uuid", "status": "PRESENT" },
    { "student_id": "uuid", "status": "ABSENT" }
  ]
}
```

---

## Service Requests

### Request Document
`POST /requests`
- **Body**: `{ "type": "TRANSCRIPT", "notes": "For application" }`

### Update Request Status (Admin)
`PATCH /requests/{id}`
- **Body**: `{ "status": "READY" }`

---

## Analytics

### Staff Performance
`GET /analytics/staff`
- **Permissions**: HOD only
- **Response**: `{ "avg_marking_time": 2.5, "attendance_rate": 95.0, ... }`
